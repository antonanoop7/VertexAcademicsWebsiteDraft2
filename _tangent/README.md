# Tangent by Vertex Academics: Website

Read SETUP.md to put this online. Students sign in with Google, progress saves to their account, and payment is a Square subscription.

- public/: the pages (sign-in and account page, the app, and host.js which links the app to accounts)
- netlify/: server code and the access check
- supabase/schema.sql: database tables and privacy rules
- test/: automated tests (node test/functions.test.mjs; node test/browser.test.js needs Playwright)

public/app.html is generated from the main Tangent source with tangent/build-host.sh.
