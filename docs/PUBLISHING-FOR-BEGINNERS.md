# Publishing the computertech packages (beginner guide)

You do two things once. After that, everything runs by itself in GitHub.

## Step 1: Make a free npm account (5 minutes)
1. Go to https://www.npmjs.com/signup and sign up. Verify your email.
2. Turn on two-factor login when it asks (use an authenticator app).

## Step 2: Make a publishing token
1. Go to https://www.npmjs.com/settings/YOUR-USERNAME/tokens and click **Generate New Token**, then **Granular Access Token**.
2. Name: `github-publish`. Expiration: 90 days or longer.
3. Permissions: **Read and write** for packages. Packages: **All packages**. Check the box that lets it bypass two-factor for publishing (needed for automation).
4. Generate it and **copy the token now**. It is only shown once.

## Step 3: Give the token to GitHub
1. Open https://github.com/sawyer7123/computertech-data/settings/secrets/actions
2. Click **New repository secret**. Name: `NPM_TOKEN`. Secret: paste the token. Save.

## Step 4: Press the publish button
1. Open https://github.com/sawyer7123/computertech-data/actions/workflows/publish.yml
2. Click **Run workflow**, then the green **Run workflow** button.
3. Wait about a minute. Green tick = published. Check https://www.npmjs.com/package/computertech-mcp

The same run also lists the server in the official MCP Registry (this part may need a second try; tell Claude if it fails).

## Using it yourself
In Claude Desktop add this to your MCP config, or in Claude Code run `claude mcp add computertech -- npx -y computertech-mcp`:
`{ "mcpServers": { "computertech": { "command": "npx", "args": ["-y", "computertech-mcp"] } } }`
