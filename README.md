# Friday

Friday is a personal AI assistant powered by OpenAI. Chat messages go to your configured OpenAI model through the local server; the API key stays on the server and is never sent to the browser. Friday uses your browser's built-in speech synthesis to read replies aloud and does not request microphone access.

## Setup

1. Install [Node.js 18.17 or newer](https://nodejs.org/) and create an [OpenAI API key](https://platform.openai.com/api-keys). API access and billing are separate from a ChatGPT subscription.
2. Copy the sample configuration and add your API key:

   ```powershell
   Copy-Item .env.example .env
   ```

   Set `OPENAI_API_KEY` to your private key. `OPENAI_MODEL` defaults to `gpt-6-luna`; change it if you want another model available to your API account. Keep `.env` private; it is ignored by Git.

3. Start Friday:

   ```powershell
   npm start
   ```

4. Open [http://localhost:3000](http://localhost:3000) to chat with Friday.

Friday verifies the API key and configured model with OpenAI before showing the connection as ready. Model availability, context limits, pricing, and usage depend on your OpenAI API account. See [OpenAI's API documentation](https://platform.openai.com/docs/) and [model list](https://platform.openai.com/docs/models).

## Deploy to Azure App Service

The GitHub Actions workflow in `.github/workflows/deploy.yml` deploys Friday to an Azure App Service when changes are pushed to `main`, or when run manually. Create a Linux Web App using Node.js 22, then add these GitHub Actions repository secrets:

- `AZURE_WEBAPP_NAME`: the App Service name.
- `AZURE_WEBAPP_PUBLISH_PROFILE`: the publish profile downloaded from the Web App's Overview page.

Add these application settings to the Web App under **Settings > Environment variables**. Use the same values as in your local `.env`; keep the API key only in App Service settings, never in the repository:

- `OPENAI_API_KEY`
- `OPENAI_MODEL`

App Service supplies `WEBSITE_HOSTNAME` and `PORT`. Friday binds to the App Service interface and accepts requests for its assigned hostname. If using a custom domain, also set `CUSTOM_HOSTNAME` to that hostname. The deployment workflow packages only the app files, not `.env`.
