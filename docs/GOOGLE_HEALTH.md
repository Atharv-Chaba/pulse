# Connect Google Health and Samsung Health

Pulse can read Fitbit, Pixel Watch and Samsung Health data through the Google Health API. It's switched on when Google keys are set in Vercel, as they are on the live site. Connecting has been confirmed with a real Google account, but **the readings haven't been compared with the Google Health app yet**, and the Samsung route hasn't been confirmed with a Galaxy Watch. The automated tests use a stand-in for Google's servers. Connect your own account and compare a few days with the Google Health app before inviting anyone.

## How the data arrives

| Source | Path |
| --- | --- |
| Fitbit, Pixel Watch | Google Health app → Google Health API → Pulse |
| Samsung Health | Samsung Health → Health Connect → Google Health app → Google Health API → Pulse |

Samsung Health has no web API that we found, so it goes through [Health Connect](https://developer.samsung.com/health/blog/en/accessing-samsung-health-data-through-health-connect) on an Android phone. Two things to expect:

- **Delays.** Each app syncs on its own schedule. Google Health checks Health Connect about [every 15 minutes](https://developers.google.com/health/data-management/sync/local-datastores), less often when the phone is idle or low on battery. Pulling down on its **Today** tab syncs right away.
- **Gaps.** Samsung lists steps, sleep, weight and exercise among the data it shares, but not resting heart rate or heart rate variability. Pulse leaves missing readings empty.

## Set it up

### 1. Google Cloud

1. Create a project in the [Google Cloud console](https://console.cloud.google.com/). A separate project for testing keeps later changes away from real users.
2. Enable the [Google Health API](https://console.developers.google.com/apis/library/health.googleapis.com).
3. Set up the consent screen with the app name, a support email and a contact email. On [Audience](https://console.developers.google.com/auth/audience), choose **External** and leave the status on **Testing**. Internal doesn't work, because Google Health doesn't support Workspace accounts.
4. On [Data Access](https://console.developers.google.com/auth/scopes), add these three scopes and save:
   - `https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly`
   - `https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly`
   - `https://www.googleapis.com/auth/googlehealth.sleep.readonly`
5. On Audience, under **Test users**, add the personal Google address of everyone who will connect, including yours. Google blocks anyone who isn't listed.
6. On [Credentials](https://console.developers.google.com/apis/credentials), create an OAuth client ID of type **Web application** with this authorised redirect URI, exactly:

   ```
   https://pulse-healthapp.vercel.app/api/google/callback
   ```

### 2. Vercel

Add these to the project's Production environment variables, then redeploy. Never put the values in the repository.

| Variable | Value |
| --- | --- |
| `GOOGLE_CLIENT_ID` | From the OAuth client |
| `GOOGLE_CLIENT_SECRET` | From the OAuth client |
| `GH_COOKIE_SECRET` | Already set for accounts. Keep it: changing it signs everyone out and disconnects Google Health |
| `GOOGLE_LOGIN_ENABLED` | Leave unset. See [Signing in with Google](#signing-in-with-google) |

### 3. Check it

1. Sign in to the Google Health app with a test user's account and make sure it has data.
2. In Pulse, open **Profile → Health data**, choose **Google Health** and connect.
3. Compare steps, sleep, resting heart rate, heart rate variability and weight with the Google Health app.
4. Repeat with a Galaxy Watch, following the steps under **Samsung Health** in Pulse.

## Limits before Google's review

- **100 users.** An unverified app is [limited to 100 users](https://developers.google.com/health/app-verification), each added by hand as a test user.
- **Reconnecting every 7 days.** In Testing, Google's [refresh tokens expire after 7 days](https://developers.google.com/identity/protocols/oauth2#expiration). Pulse then shows **Reconnect Google Health**. Once the app's status is **In production**, tokens generally last until they are revoked or go unused for six months.

## Opening it to everyone

The three scopes are restricted, so public use needs both of these:

1. **OAuth verification.** Google reviews the app, why it needs each scope, and a demonstration video. You must also prove you own the domain in Search Console, and host a privacy policy on it. Pulse has no privacy policy page yet. The in-app disclosure Google asks for is already shown before its consent screen.
2. **A security assessment (CASA)** by an approved third party, repeated every year. Google's documentation puts the fee at **$500 to $4,500**, and the time at 2–3 weeks for tier 2 or 4–6 weeks for tier 3. Google tells you when to start.

Details: [app verification](https://developers.google.com/health/app-verification).

## Signing in with Google

This is separate from Google Health and off by default. To offer it, set `GOOGLE_LOGIN_ENABLED` to `true` and redeploy; it uses the same OAuth client and redirect URI.

Pulse doesn't verify email addresses, so it never links a Google account to an existing Pulse account with the same email. That person is asked to log in with their password instead.
