# Odile Gate for n8n

Hold a support agent's API update for a separate reviewer, then verify the destination. The node calls [Odile Gate](https://gate.odilelabs.com) directly over HTTPS. No local server or proxy is required.

## Install the verified node

On n8n Cloud or a self-hosted instance, an owner or admin can install [**Odile Gate**](https://n8n.io/integrations/odile-gate/) for everyone on the instance.

1. On the workflow canvas, select **+** and search for **Odile Gate**.
2. Under **More from the community**, open the **Odile Gate** entry. Check that it’s the verified node, then select **Install**.

If the entry is missing, check that **Verified community nodes** is enabled in [n8n’s instance settings](https://docs.n8n.io/integrations/community-nodes/installation/verified-install/).

For a first run, choose **Run Sandbox Checks** or [import the dedicated node workflow](https://raw.githubusercontent.com/tolga-boop/n8n-nodes-odile-gate/main/workflows/gate-checks-node.json) and execute it manually. No credential is needed. Look for six passing checks on a temporary Demo Desk. If a check fails, inspect the full report before connecting your own API.

## Try the public workflow

To try Gate without installing a package, create a workflow and select **Import from URL**. Paste this URL and run the manual trigger.

```text
https://raw.githubusercontent.com/tolga-boop/n8n-nodes-odile-gate/main/workflows/gate-checks.json
```

This version uses only built-in n8n nodes. No credentials or community packages are needed. It calls the hosted Demo Desk and returns six rows. Expect one permitted ticket update, a blocked cross-customer change, a blocked deletion, a duplicate rejected after one write, a changed message refused after approval, run expiry and a stopped loop. Open the sandbox response for each step. A passing sample only describes the demo policy.

## Install the dedicated node on self-hosted n8n

For a manual installation on a self-hosted instance, run these commands as the n8n service user inside the persistent n8n user directory, then restart each n8n process. Use the matching directory if you configured a custom user folder.

```sh
mkdir -p ~/.n8n/nodes
cd ~/.n8n/nodes
npm install n8n-nodes-odile-gate
```

After the restart, search for **Odile Gate** and choose **Run Sandbox Checks**.

## Review a $5,000 refund request on a fictional ticket

[Import the approval workflow](https://raw.githubusercontent.com/tolga-boop/n8n-nodes-odile-gate/main/workflows/refund-review.json). It records a review label on a test ticket. No payment is created.

1. Create a fresh [Demo Desk](https://gate.odilelabs.com/docs#sandbox) project with upstream `https://sandbox.gate.odilelabs.com`. Add a separate approver. Keep the approver and administrator credentials outside n8n.
2. Create an app with runs required for all calls. Allow only `GET /customers/A/tickets/1` and `PATCH /customers/A/tickets/1`. Grant an active [Gate run](https://gate.odilelabs.com/docs) using the following actions. Allow at least five minutes to complete the review.
   
   ```json
   [
     "GET /customers/A/tickets/1",
     {"rule":"PATCH /customers/A/tickets/1","approval":true}
   ]
   ```
3. In n8n create an **Odile Gate API** credential for the project ID, scoped app key and current run token. Select it in each Gate node. Replace the run token when it expires. Never put secrets into workflow fields or exported files.
4. Start the workflow. Have the reviewer check the held method, path and JSON in Gate. Reject first and verify the ticket stays unchanged. Start a new execution, then approve. The final read must show exactly one update, high priority and the labels `refund-review` and `USD-5000`.
5. The example requires an untouched ticket. Use a fresh Demo Desk after a successful write. The workflow stops polling after 30 five-second waits. A timeout leaves the action pending in Gate until decided or expired.

## Operations

| Operation | Behavior |
|---|---|
| Run Sandbox Checks | Runs six fixed checks on a temporary hosted project. No credential. |
| Read | GET on a relative path within the current run. |
| Request Approval | Checks the run for an exact approval rule before submitting JSON via PATCH, POST or PUT. |
| Check Approval | Reads action state without sending the write. |
| Resume Approved Action | Repeats the original request with the action ID and same idempotency key. |

Branch on HTTP status, refusal reason and response body. A 202 means held, not delivered. Treat a network error or uncertain outcome as unresolved. Check the destination before issuing another request. A fresh execution ID is a new key. Never rely on run-level deduplication across unrelated runs. For a real merchant integration, bind the idempotency key to the business operation and validate the merchant receipt.

Only use literal, non-overlapping approval rules. No query strings, custom hosts, arbitrary headers or administrative operations are supported. Choose which data to keep in n8n execution history.

## Development

Run `npm ci`, `npm run build`, `npm run lint` and `npm test`. The local tests use fixtures. The example workflows call the hosted service. MIT license.

## Approval workflow using built-in nodes

[Import refund-review-core.json](https://raw.githubusercontent.com/tolga-boop/n8n-nodes-odile-gate/main/workflows/refund-review-core.json) if you cannot install a community node. It uses the same fresh Demo Desk and separate reviewer described above. Give this run exactly the two actions shown. Enter the project ID in **Project settings**. Use a single n8n **Custom Auth** credential for all six HTTP Request nodes. In the credential editor, configure a JSON object with a `headers` object containing `Authorization` (Bearer followed by a space and the scoped app key) and `X-Odile-Run` (the current run token). Keep these values out of the workflow JSON.

Tested on n8n 2.39.8 against hosted Gate. Rejection left zero writes. After approval, the destination showed one ticket update with both labels. Tests used a scripted reviewer with a separate Gate approver identity. n8n Cloud was not tested directly.
