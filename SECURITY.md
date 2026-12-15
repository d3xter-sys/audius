# Security

## Reporting a vulnerability

Please do not open a public issue for a security problem. Use GitHub's **Report a vulnerability** button on the
repository's Security tab, or contact the maintainer privately through the email or profile linked on GitHub.

## Handling secrets

- Secrets (`DISCORD_TOKEN`, `LAVALINK_PASSWORD`, `SPOTIFY_CLIENT_SECRET`, `DISCORD_CLIENT_SECRET`, `SESSION_SECRET`, the YouTube
  `refreshToken`) live only in `.env` and `infra/lavalink/application.yml`. Both files are git-ignored. Never commit them.
- If a token ever appears in a commit, an issue, a log or a screenshot, treat it as leaked: reset it in the Discord Developer
  Portal (Bot, Reset Token) and revoke the YouTube login from the Google account's security page.
- Use a throwaway Google account for the YouTube sign-in, never your main one.
- Never share your server's SSH key. Use one key pair per person and remove keys that are no longer needed.
