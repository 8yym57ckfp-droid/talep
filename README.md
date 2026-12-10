# EC PAY Partner Sandbox Test Site

This repository runs a small Node.js web service that serves the test page and proxies calls to the EC PAY sandbox API. The sandbox API key is read only by the server from an environment variable and is never embedded in browser JavaScript.

## Required Render service

Deploy this repository as a **Web Service**, not a Static Site. The included `render.yaml` defines the service. The older static-site deployment will not run `server.js` and therefore cannot proxy API requests.

Set these environment variables in Render:

- `EC_PAY_API_BASE_URL`: the base URL of the EC PAY panel, for example `https://YOUR-EC-PAY-PANEL.onrender.com` (no trailing slash).
- `EC_PAY_SANDBOX_API_KEY`: the one-time `ecpay_test_...` key created in the Owner panel's API Integrations page.

Set Node to version 18 or later. Build command: `npm install`. Start command: `npm start`.

## Setup order

1. Deploy the EC PAY panel changes that add the isolated sandbox partner endpoints and the Owner sandbox-key screen.
2. In Owner → API Integrations → Sandbox partner API, create a key for this test site and copy it once.
3. Deploy this repository as a Render Web Service and add the two environment variables above.
4. Open the test site's URL and submit a test deposit or withdrawal. The page sends requests to its own backend; its backend forwards them to the EC PAY sandbox endpoint using the hidden key.

## Safety

Use sandbox keys only. The API creates synthetic `pending` records in a separate sandbox store. It does not create live payment sessions, change balances, touch wallets, or initiate payments/transfers. Do not use live partner keys in this repository.
