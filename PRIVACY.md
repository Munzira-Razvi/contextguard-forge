# ContextGuard Privacy Policy

Last updated: December 2026

ContextGuard is an Atlassian Forge app that helps teams investigate the
security context of Jira work items. It runs on Atlassian's infrastructure.

## What the app accesses
When a user asks the ContextGuard agent (or an MCP client) to investigate a
work item, the app reads the following on behalf of that user, using that
user's own permissions:

- The Jira work item (summary, status, labels and linked work items)
- Confluence pages that match the topic (title, excerpt and link)
- The names of the creator and contributors of those pages, from Atlassian's
  Teamwork Graph

## What the app stores
ContextGuard does not store this data. It does not copy, persist or cache
personal data, account IDs or content in its own systems or in Forge
storage. Results are computed for each request and returned in the response.
Operational logs contain only counts and error messages, never names, emails
or content.

## Sharing
The app does not send data to any external service or third party. It only
calls Atlassian APIs.

## AI and MCP clients
Responses are shown through Atlassian Rovo, or through an MCP client that the
user chooses to connect. Data returned by the app is passed to that agent or
client as part of the conversation, under the user's own Atlassian and client
settings.

## Contact
Questions: https://github.com/<Munzira-Razvi>/contextguard-forge/issues