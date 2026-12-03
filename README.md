# Friday

Friday is a personal AI assistant powered by a cloud model. It defaults to Kilo's anonymous free-model router, so no API key is needed. OpenAI is also available as an optional provider. Friday uses your browser's built-in speech synthesis to read replies aloud and does not request microphone access.

## Setup

1. Install [Node.js 18.17 or newer](https://nodejs.org/).
2. Copy the sample configuration:

   ```powershell
   Copy-Item .env.example .env
   ```

   The default uses Kilo's `kilo-auto/free` model and requires no API key. Kilo limits anonymous access to 200 requests per hour per IP. Its free router may send prompts to upstream providers that log or use them to improve services; do not send personal or confidential data. See [Kilo's data-handling details](https://kilo.ai/docs/gateway/models-and-providers).

   To use OpenAI instead, set `AI_PROVIDER=openai`, add an `OPENAI_API_KEY`, and optionally change `AI_MODEL` (default `gpt-6-luna`). OpenAI API access and billing are separate from a ChatGPT subscription. Keep `.env` private; it is ignored by Git.

3. Start Friday:

   ```powershell
   npm start
   ```

4. Open [http://localhost:3000](http://localhost:3000) to chat with Friday.

Friday verifies the selected provider and model before showing the connection as ready. Free-model availability and limits can change; see the [Kilo Gateway documentation](https://kilo.ai/docs/gateway) and the [awesome-free-llm-apis provider list](https://github.com/mnfst/awesome-free-llm-apis) for other options and their terms.

## Deploy to Azure App Service

The GitHub Actions workflow in `.github/workflows/deploy.yml` deploys Friday to an Azure App Service when changes are pushed to `main`, or when run manually. Create a Linux Web App using Node.js 22, then add these GitHub Actions repository secrets:

- `AZURE_WEBAPP_NAME`: the App Service name.
- `AZURE_WEBAPP_PUBLISH_PROFILE`: the publish profile downloaded from the Web App's Overview page.

Add `AI_PROVIDER` and `AI_MODEL` to the Web App under **Settings > Environment variables**, using the same values as in your local `.env`. Set `OPENAI_API_KEY` there only if `AI_PROVIDER=openai`; keep it in App Service settings, never in the repository:

- `AI_PROVIDER`
- `AI_MODEL`
- `OPENAI_API_KEY`

App Service supplies `WEBSITE_HOSTNAME` and `PORT`. Friday binds to the App Service interface and accepts requests for its assigned hostname. If using a custom domain, also set `CUSTOM_HOSTNAME` to that hostname. The deployment workflow packages only the app files, not `.env`.
