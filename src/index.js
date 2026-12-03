import api, { route } from '@forge/api';
import { detectSensitiveTopic, scoreRisk } from './riskScoring';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readInput(args, name) {
  return args?.[name] ?? args?.payload?.[name];
}

function pickCloudId(args, extra, fallback) {
  const candidates = [
    args?.context?.cloudId,
    args?.payload?.context?.cloudId,
    extra?.context?.cloudId,
    extra?.cloudId,
    fallback,
  ];
  return candidates.find((c) => typeof c === 'string' && UUID.test(c)) || '';
}

async function getSiteOrigin() {
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/serverInfo`);
    if (!res.ok) return '';
    const info = await res.json();
    return new URL(info.baseUrl).origin;
  } catch (e) {
    return '';
  }
}

async function fetchIssue(issueKey) {
  const res = await api.asUser().requestJira(
    route`/rest/api/3/issue/${issueKey}?fields=summary,status,labels,issuelinks`
  );
  if (!res.ok) {
    return { error: `Could not read ${issueKey} (HTTP ${res.status}).` };
  }
  const issue = await res.json();
  const origin = await getSiteOrigin();
  const link = (key) => (origin ? `${origin}/browse/${key}` : undefined);
  const selfMatch = /\/ex\/jira\/([0-9a-f-]{36})\//i.exec(issue.self || '');

  const linkedIssues = (issue.fields.issuelinks || [])
    .map((l) => l.outwardIssue || l.inwardIssue)
    .filter(Boolean)
    .map((o) => ({
      key: o.key,
      summary: o.fields.summary,
      status: o.fields.status.name,
      statusCategory: o.fields.status.statusCategory?.key,
      url: link(o.key),
    }));

  return {
    key: issue.key,
    summary: issue.fields.summary,
    status: issue.fields.status.name,
    statusCategory: issue.fields.status.statusCategory?.key,
    labels: issue.fields.labels || [],
    url: link(issue.key),
    siteOrigin: origin,
    cloudIdFromSelf: selfMatch ? selfMatch[1] : '',
    linkedIssues,
  };
}

function publicIssue(issue) {
  const { cloudIdFromSelf, ...rest } = issue;
  return rest;
}

async function searchConfluence(cql, origin) {
  const res = await api.asUser().requestConfluence(
    route`/wiki/rest/api/search?cql=${cql}&limit=5`
  );
  if (!res.ok) return { error: `Confluence search failed (HTTP ${res.status}).` };
  const data = await res.json();
  const base = data._links?.base || (origin ? `${origin}/wiki` : '');
  return {
    results: (data.results || []).map((r) => {
      const idFromUrl = /\/pages\/(\d+)/.exec(r.url || '');
      return {
        id: r.content?.id || (idFromUrl ? idFromUrl[1] : undefined),
        title: r.title,
        excerpt: r.excerpt,
        url: r.url ? (r.url.startsWith('http') ? r.url : `${base}${r.url}`) : undefined,
      };
    }),
  };
}

async function findEvidence(topic, origin) {
  const safe = String(topic).replace(/["\\]/g, '');

  const labeled = await searchConfluence(
    `type = page AND label = "security-policy" AND text ~ "${safe}"`,
    origin
  );
  if (labeled.error) return labeled;
  if (labeled.results.length > 0) {
    return { source: 'labeled security-policy pages', results: labeled.results };
  }

  const general = await searchConfluence(`type = page AND text ~ "${safe}"`, origin);
  if (general.error) return general;
  return {
    source: 'general search; none of these are labeled security policies',
    results: general.results,
  };
}

async function twg(query, operationName) {
  try {
    const client = api.asUser();
    if (typeof client.requestTeamworkGraph !== 'function') {
      return {
        error:
          'requestTeamworkGraph is not available in this @forge/api version. Run npm install @forge/api@latest and redeploy.',
      };
    }
    const res = await client.requestTeamworkGraph(query, {}, operationName);
    if (typeof res?.ok === 'boolean' && !res.ok) {
      return { error: `Teamwork Graph request failed (HTTP ${res.status}).` };
    }
    const body = typeof res?.json === 'function' ? await res.json() : res;
    if (body?.errors?.length) {
      return { error: `Teamwork Graph returned an error: ${body.errors[0].message}` };
    }
    return { data: body?.data };
  } catch (e) {
    return { error: `Teamwork Graph call failed: ${e.message}` };
  }
}

const namesOf = (connection) =>
  (connection?.edges || []).map((e) => e?.node?.name).filter(Boolean);

async function lookupPeople(cloudId, pages) {
  if (!cloudId) {
    return { available: false, note: 'Cloud ID was not available, so Teamwork Graph was not queried.', pages: [] };
  }
  const targets = pages.filter((p) => /^\d+$/.test(String(p.id || ''))).slice(0, 3);
  console.log('contextguard people lookup', { hasCloudId: true, pages: targets.length });
  if (targets.length === 0) {
    return { available: false, note: 'No page ids were available for the people lookup.', pages: [] };
  }

  const results = [];
  for (const page of targets) {
    const ari = `ari:cloud:confluence:${cloudId}:page/${page.id}`;
    const query = `query contextguard_pagepeople {
      creator: confluencePageCreator(id: "${ari}", first: 1) {
        edges { node { ... on AtlassianUser { name } } }
      }
      contributors: confluencePageContributors(id: "${ari}", first: 5) {
        edges { node { ... on AtlassianUser { name } } }
      }
    }`;
    const out = await twg(query, 'contextguard_pagepeople');
    if (out.error) {
      return { available: false, note: out.error, pages: results };
    }
    const creator = namesOf(out.data?.creator)[0] || null;
    const contributors = [...new Set(namesOf(out.data?.contributors))];
    results.push({ title: page.title, url: page.url, creator, contributors });
  }

  const anyone = results.some((r) => r.creator || r.contributors.length > 0);
  return {
    available: anyone,
    note: anyone
      ? 'Names come from Teamwork Graph.'
      : 'Teamwork Graph returned no people. That can mean no data or that the graph scopes were not granted.',
    pages: results,
  };
}

export async function getIssueContext(args) {
  const issueKey = readInput(args, 'issueKey');
  if (!issueKey) return { error: 'No issue key was provided.' };
  const issue = await fetchIssue(issueKey);
  return issue.error ? issue : publicIssue(issue);
}

export async function findSecurityEvidence(args) {
  const topic = readInput(args, 'topic');
  if (!topic) return { error: 'No topic was provided.' };
  return findEvidence(topic, '');
}

export async function analyzeContextualRisk(args, extra) {
  const issueKey = readInput(args, 'issueKey');
  if (!issueKey) return { error: 'No issue key was provided.' };

  const issue = await fetchIssue(issueKey);
  if (issue.error) return issue;
  const issueOut = publicIssue(issue);

  const sensitive = detectSensitiveTopic(issueOut.summary, issueOut.labels);
  let evidence = { source: 'not searched', results: [] };
  let evidenceError = null;

  if (sensitive) {
    const found = await findEvidence(sensitive.term, issueOut.siteOrigin);
    if (found.error) {
      evidenceError = found.error;
    } else {
      evidence = found;
    }
  }

  const policyPages =
    evidence.source === 'labeled security-policy pages' ? evidence.results : [];

  const cloudId = pickCloudId(args, extra, issue.cloudIdFromSelf);
  const peopleToConsult =
    policyPages.length > 0
      ? await lookupPeople(cloudId, policyPages)
      : {
          available: false,
          note: 'No labeled policy pages were found, so no people lookup was done.',
          pages: [],
        };

  const risk = scoreRisk({
    issue: issueOut,
    linkedIssues: issueOut.linkedIssues,
    policyPages,
    sensitive,
  });

  return { issue: issueOut, evidence, evidenceError, risk, peopleToConsult };
}