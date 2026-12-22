# Preflight privacy policy

Last updated: December 22, 2026

This covers both Preflight apps: the Jira/Confluence app and the Bitbucket app.

**What Preflight stores**
- Rules: title, reason, check, file patterns, and links to the Jira issues or Confluence pages they came from.
- Atlassian account IDs of rule owners and approvers. Preflight does not store names, email addresses or avatars as separate fields.
- Rule activity, such as a check result or a reported near miss, with a reference to the pull request.
- In the Bitbucket app: a copy of the approved rules, the ID of each comment it posts, and the connection URL and secret.

Rule text is written by your users or drafted by the Rovo agent from your content, so it can contain whatever they put in it.

**What Preflight reads but does not store**
- Pull request files, to run the checks.
- Jira issues and Confluence pages, to draft rules.

**Where data goes**
- Data is stored in Atlassian Forge hosted storage. We run no servers of our own, and we don't sell data or use it for advertising.
- The Jira app sends approved rules to the Bitbucket app you connect. Approved rules are also published to your site's Teamwork Graph, where users of your site can find them.
- If a user connects an AI coding tool to Preflight, that tool receives the rules it asks for. Its provider's privacy policy then applies.
- Error logs are kept by Atlassian Forge and may be visible to us for support.

**Deletion**
Uninstalling an app deletes its stored data under [Atlassian's hosted storage lifecycle](https://developer.atlassian.com/platform/forge/storage-reference/hosted-storage-data-lifecycle/). Issues, pages and comments created in Jira, Confluence or Bitbucket stay there until you delete them.

**Contact**
Open an issue at https://github.com/hoangviet2/PreFlight/issues. Issues are public, so please don't include private data.
