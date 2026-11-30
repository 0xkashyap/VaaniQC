# VaaniQC — Voice-First Factory QC

Voice-first quality control prototype for Indian factory floors supporting Hindi (`hi-IN`), Tamil (`ta-IN`), Telugu (`te-IN`), Indian English (`en-IN`), and mixed-language speech (Hinglish/Tanglish).

## Quick Start (Docker)

No API keys or `.env` file required.

```bash
docker compose up --build
```

Open [http://localhost:3000](http://localhost:3000).

## Local Development

```bash
npm install
npm run dev
```

## Features
- **Worker Mode**: Part & sample-count selection, Web Speech API voice capture + `Simulate speech` fallback, 2s smooth auto-confirm read-back, green/red tolerance feedback, 2 voice retries before manual keypad, and offline IndexedDB queueing.
- **Supervisor Mode**: Live KPIs, out-of-spec & critical line-hold alerts, control chart, multi-select / delete-all feed management, part & parameter configuration, and CSV export.
