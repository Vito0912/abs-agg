# Setting up the Spotify provider

The Spotify provider needs a Client ID and Client Secret from a Spotify developer app. This guide walks through creating both. The whole setup takes about five minutes.

## Before you start

You need a Spotify account **with an active Spotify Premium subscription**. Since 2026, Spotify requires Premium for Web API access on the Personal tier, which is what every new developer app starts on. A free account is not enough.

You do not need to enter payment details anywhere in the developer dashboard, and the API access itself costs nothing.

## Create the app

1. Open the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) and log in with your Spotify account.
2. Click **Create app**.
3. Fill in the form:
   - **App name**: anything you like, for example `abs-agg`. Users never see this for our use case.
   - **App description**: anything, for example `Audiobook metadata lookup for my homelab`.
   - **Redirect URI**: the form requires at least one entry, but abs-agg never uses it. It authenticates server-to-server without involving a Spotify user login. Enter a placeholder such as `http://127.0.0.1:3000/callback` and click **Add**.
4. Accept the Developer Terms of Service and click **Save**.
5. The app overview page opens. Copy the **Client ID**. Click **View client secret** and copy the **Client Secret** too.

Treat the Client Secret like a password. Do not commit it to git, post it in tickets, or paste it into browser-based tools you do not control. If it ever leaks, use **Rotate client secret** on the same page.

## Configure abs-agg

Set both values as environment variables:

```
SPOTIFY_CLIENT_ID=your-client-id
SPOTIFY_CLIENT_SECRET=your-client-secret
```

For a Docker or Portainer deployment, add them to the stack environment variables and redeploy. For a bare-metal install, put them in your `.env` file. The Spotify provider registers itself only when both variables are present, and it stays inactive without them. No restart of other providers or reconfiguration of Audiobookshelf is needed beyond that.

You can verify the provider is active by querying it directly once the server is running:

```
curl "http://localhost:3000/spotify/search?title=The+Hobbit"
```

If authentication is enabled with `AUTH_TOKEN`, add the matching `Authorization` header as usual.

## Things worth knowing

- **Pick a supported market.** Spotify sells audiobooks only in the US, UK, Canada, Ireland, New Zealand and Australia. The provider defaults to the `US` market. Even if you live somewhere else, catalog metadata for these markets is still returned, so just leave the default or pick one of the supported two-letter codes (`US`, `GB`, `CA`, `IE`, `NZ`, `AU`).
- **Usage quota is shared per Spotify account.** If you run several apps under the same developer account, they all draw from one quota pool. abs-agg caches aggressively, so normal audiobook browsing should stay well within limits. If the quota is exceeded, the provider backs off automatically and returns a retry hint to Audiobookshelf.
- **No user management needed.** The dashboard has a User Management section with a five-user cap on the Personal tier. It applies only to apps where Spotify users log in. abs-agg uses the Client Credentials flow, which involves no user accounts at all, so you can ignore that section entirely.
- **Publisher is no longer returned.** Spotify removed the `publisher` field (and market availability lists) from audiobook API responses for apps created after February 2026. Metadata like title, authors, narrators, cover, description, duration and chapter timings is unaffected and still mapped.
- **Personal use only.** The Personal tier is meant for non-commercial personal projects, which covers a self-hosted Audiobookshelf setup. Serving other people's libraries at scale would require Spotify's Business tier and is out of scope for a homelab.

## Removing access

If you ever want to revoke access, delete the app in the developer dashboard or rotate its secret, then remove the two environment variables and restart abs-agg.
