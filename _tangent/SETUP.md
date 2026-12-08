# Putting Tangent Online

The `_tangent` folder is the full Tangent website. Students sign in with Google, their progress saves to their account, and access is paid through a Square subscription.

You will set up four free accounts. Do them in this order, because later steps need keys from earlier ones. It takes about an hour. Wherever this guide says `your-site`, use your real web address, for example `tangent.vertexacademics.com.au`.

Keep a private note open as you go. Paste each key into it as you get it. Never put the keys marked **secret** in an email, a chat or any public file.

---

## 1. Supabase (Accounts and Saved Data)

1. Go to **supabase.com**, sign up and click **New project**. Pick the **Sydney** region and choose a strong database password.
2. When the project is ready, open **SQL Editor**, click **New query**, paste in everything from `supabase/schema.sql`, and click **Run**.
3. Make yourself a teacher. In the same editor, run this line with your own Google email:
   `insert into public.admins (email) values ('you@gmail.com');`
4. Open **Project Settings → API** (on newer dashboards: **Project Settings → Data API** and **API Keys**) and copy three things into your note:
   - **Project URL** → this is `SUPABASE_URL`
   - **Publishable key** (starts `sb_publishable_`), or the legacy **anon public** key → this is `SUPABASE_ANON_KEY`
   - **Secret key** (starts `sb_secret_`), or the legacy **service_role** key → this is `SUPABASE_SERVICE_ROLE_KEY` (**secret**)

## 2. Google Sign-In

1. Go to **console.cloud.google.com** and create a project called Tangent.
2. Open **APIs & Services → OAuth consent screen**:
   - Choose **External**.
   - App name: Tangent by Vertex Academics. Add your support email.
   - Under authorised domains, add `supabase.co` and your own domain.
   - Publish the app, so anyone with a Google account can sign in.
3. Open **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Choose **Web application**.
   - Under **Authorised redirect URIs**, add `https://YOUR-PROJECT.supabase.co/auth/v1/callback`. This is your Supabase Project URL with `/auth/v1/callback` on the end.
   - Copy the **Client ID** and **Client secret**.
4. Back in Supabase, open **Authentication → Sign In / Providers → Google**:
   - Turn it on, paste the Client ID and Client secret, and save.
5. In Supabase **Authentication → URL Configuration**:
   - Set **Site URL** to `https://your-site`.
   - Under **Redirect URLs**, add `https://your-site/**`.
   - If you test on the temporary Netlify address first, also add `https://YOUR-SITE.netlify.app/**`.

## 3. Square (Payments)

1. In your **Square Dashboard**, create a subscription plan:
   - Find it under **Subscriptions** or **Items → Subscription plans**, depending on your dashboard.
   - Set the price and how often it charges, for example $19.99 every month. You can add a free trial as the first phase.
2. Go to **developer.squareup.com**, sign in with the same Square account, and click **Create an application** (name it Tangent).
3. Open the application and switch the toggle at the top to **Production**. Copy the **Production Access token** into your note. This is `SQUARE_ACCESS_TOKEN` (**secret**).
4. You will choose the plan's ID in step 5. The site lists it for you after you first sign in as a teacher.

If Square has no subscription option for your account, contact Square support. The site still works without it: students on your free list can get in, but no one can pay.

## 4. Netlify (Hosting)

Tangent lives in the `_tangent` folder of your website repository. Your main site stays on GitHub Pages at vertexacademics.com.au and gets a **Tangent** tab that sends students to the Tangent sign-in page. Tangent itself needs server code, so it runs on Netlify at `tangent.vertexacademics.com.au`. GitHub Pages skips folders that start with `_`, so nothing in `_tangent` appears on the main site.

1. Go to **netlify.com** and sign up with GitHub.
2. Click **Add new site → Import an existing project** and pick **VertexAcademicsWebsiteDraft2**.
3. Under **Base directory**, enter `_tangent`. Leave everything else as it is; `_tangent/netlify.toml` handles the rest. Click **Deploy**.
4. Open **Site configuration → Environment variables** and add these:

   | Name | Value |
   |---|---|
   | `SUPABASE_URL` | from step 1 |
   | `SUPABASE_ANON_KEY` | from step 1 |
   | `SUPABASE_SERVICE_ROLE_KEY` | from step 1 (secret) |
   | `SQUARE_ACCESS_TOKEN` | from step 3 (secret) |
   | `COOKIE_SECRET` | any long random text, at least 40 characters. Mash the keyboard; you never need to type it again (secret) |
   | `SQUARE_PLAN_VARIATION_ID` | leave this out for now |

5. Open **Deploys → Trigger deploy → Deploy site**, so the new settings take effect.
6. Open **Domain management → Add a domain** and enter `tangent.vertexacademics.com.au`.
   - Then, wherever your domain's DNS is managed (the company you bought vertexacademics.com.au from), add a **CNAME** record: name `tangent`, value your Netlify address (for example `vertex-tangent.netlify.app`).
   - This doesn't affect your main site. The secure padlock certificate is set up automatically within an hour.
   - The **Tangent** tab on your main site already points to `https://tangent.vertexacademics.com.au`.

## 5. Switch On Payments

1. Open your site and click **Continue With Google** using the email you added as a teacher. You'll go straight into Tangent.
2. Open the round account button (top right) → **Account and Subscription**. The **Square Plans** box lists your plans with their IDs.
3. Copy the ID of the plan students should buy. In Netlify, add it as `SQUARE_PLAN_VARIATION_ID`, then redeploy (Deploys → Trigger deploy).
4. Test it: sign in with a different Google account. You should see the price and a **Subscribe** button.

---

## Day-to-Day

- **Give a student free access:** in Supabase **Table Editor → free_access**, insert a row with their Google email.
- **Add another teacher:** add their email to the **admins** table.
- **See subscriptions:** the **subscriptions** table in Supabase, or your Square Dashboard.
- **Cancellations:** students cancel from **Account and Subscription**. They keep access until the end of the period they've paid for. You can also cancel in Square; the site notices within a few hours, or straight away when the student next signs in.
- **Refunds:** issue them in Square as usual.

## Updating Tangent

When I add papers or change the app, only `_tangent/public/app.html` changes. Once it's in GitHub, Netlify redeploys on its own. Students' saved progress isn't affected.

## How It Fits Together

- `public/index.html` is the sign-in, subscribe and account page.
- `public/app.html` is Tangent itself. `public/host.js` connects it to the student's account: it saves progress, sends work to the teacher and handles downloads.
- `netlify/functions/` is the server code:
  - `enter` checks access and lets the student in.
  - `checkout` starts a Square payment.
  - `cancel` cancels a subscription.
  - `plans` lists your Square plans.
  - `config` gives the page its public Supabase settings.
  - `leave` signs the student out.
- `netlify/edge-functions/gate.js` only serves Tangent to people who have signed in and have access.
- `supabase/schema.sql` creates the tables and the rules that keep each student's data private. Teachers can read everyone's work; students only their own.
