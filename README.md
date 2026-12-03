# ContextGuard

An AI security-context analyst for Jira and Confluence, built on Atlassian Forge.

When a team works on a security-sensitive change, ContextGuard looks at the
Jira work item, its linked work, and your Confluence security policies, then
returns an evidence-backed risk score and the people to consult. Every claim
comes with a link, and the score is computed by transparent rules in code, not
by the AI.

## Install
Installation link: PASTE-YOUR-FULL-INSTALLATION-LINK-HERE

Requirements: an Atlassian Cloud site with Jira, Confluence and Rovo, and admin
rights to install the app. The app is read-only. It stores nothing.

## Try it (about 10 minutes)
A fresh site has no data, so create this small sample project first.

**Jira** - create a space with key `SB`, then create four work items in order:
1. `Authentication security review` (add the label `security`)
2. `Update login system` (set status to In Progress)
3. `Session management review` (add the label `security`)
4. `Update API documentation` (set status to Done)

Open SB-2, choose Link work item, pick "relates to", and select SB-1.

**Confluence** - create a space named `SecureBank` and publish three pages. Add
the label `security-policy` to each one:
- `Authentication Security Policy`: All changes to the login or authentication
  system require a security review before release. Multi-factor authentication
  must remain enforced. Password handling changes need approval from the
  security team.
- `Session Management Policy`: Sessions must expire after 15 minutes of
  inactivity. Session tokens must be rotated after login.
- `Security Review Procedure`: Any task touching authentication or sessions
  needs a linked security review ticket before release.

Wait a few minutes for Confluence search to index the pages.

**Ask the agent** - open Rovo, choose **ContextGuard Security Analyst**, and send:
- `Investigate the security context of SB-2` (expect 75/100, High attention)
- `Investigate the security context of SB-4` (expect 0, Low attention)
- `Investigate the security context of SB-99` (expect a safe "insufficient evidence")

## How the score works
It is a ContextGuard prioritization score from 0 to 100. It is not a CVSS score.

| Factor | Points |
|---|---|
| Security-sensitive area (login, auth, password, session, token, payment, encryption) | 25 |
| Unresolved linked work, 15 each, up to 30 | up to 30 |
| A labeled security policy applies | 15 |
| Work in progress while a related item is still open | 20 |
| Sensitive issue with no linked review | 10 |

## Atlassian technology used
- **Rovo agent:** a `rovo:agent` module with three `rovo:action` actions.
- **Atlassian MCP:** a `rovo:mcp` module exposes the same three actions as tools.
  To test from an MCP client, a site admin enables Expose tools to MCP-compatible
  apps under Connected apps, then connects to
  `https://mcp.atlassian.com/forge/cac3bf7d-a102-4a27-8b9f-df6db6a760ba`.
- **Teamwork Graph:** curated queries (`confluencePageCreator` and
  `confluencePageContributors`) through `requestTeamworkGraph` find the people to
  consult for each policy page. Scopes: `read:graph:page:confluence` and
  `read:graph:user:atlassian`.
- **Jira and Confluence REST APIs:** read-only, run as the current user.

## Safety choices
- The agent only reports what the tools return and says so when evidence is missing.
- All calls run with the current user's permissions.
- Only names are read from Teamwork Graph, never emails.
- See [PRIVACY.md](PRIVACY.md).

Category: Apps for Software Teams.