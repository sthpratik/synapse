# Architecture

## Service overview diagram

Explorable Archify diagram of the HTTP service (triggers → queue → runner → reports):

- [Architecture Diagram](architecture-diagram.md) (embedded in Docsify)
- [Full-screen interactive HTML](diagrams/synapse-service-architecture.html)

## Overview

Synapse follows a modular architecture that separates concerns between configuration validation, parameter generation, and K6 script execution. The same runner powers the CLI and the HTTP service.

```mermaid
graph TD
    A[YAML Config] --> B[Config Validator]
    B --> C[Parameter Generator]
    C --> D[K6 Script Generator]
    D --> E[K6 Execution]
    E --> F[Results]
```

## Core Components

### Configuration Validator
- Validates YAML configuration using Joi schema
- Ensures all required fields are present
- Validates parameter types and options

### Parameter Generators
- **IntegerGenerator**: Generates random integers with optional padding
- **StringGenerator**: Creates random strings with configurable character sets
- **ArrayGenerator**: Selects random values from predefined arrays
- **CSVGenerator**: Loads values from CSV files
- **URLGenerator**: Handles URL loading and encoding

### K6 Script Generator
- Converts validated configuration to executable K6 JavaScript
- Handles both construct and batch execution modes
- Integrates all K6 options and scenarios

### CLI Interface
- Built with Commander.js
- Supports init, run, validate, and generate commands
- Provides dry-run and output options

### HTTP Service
- Express + TypeScript entrypoint (`src/server.ts`)
- **ConfigResolver** — mount name, upload, body, or remote URL
- **RunStore** — filesystem registry under `DATA_DIR`
- **JobQueue** — concurrency-capped async execution of `SynapseRunner`
- **UI** — EJS pages for run list, detail, and share links
- See [Service (HTTP / Docker)](service.md)

## Execution Modes

### Construct Mode
Dynamically builds URLs using base URL and parameters:
1. Load and validate configuration
2. Generate parameter values
3. Construct URLs using template
4. Execute K6 test

### Batch Mode
Uses pre-built URLs from CSV files:
1. Load and validate configuration
2. Read URLs from CSV file
3. Execute K6 test with URL list

## Data Flow

1. **Input**: YAML configuration file
2. **Validation**: Schema validation and type checking
3. **Generation**: Parameter value generation
4. **Script Creation**: K6 JavaScript generation
5. **Execution**: K6 test execution
6. **Output**: Test results and metrics

### Service data flow

1. **Trigger**: HTTP GET/POST resolves a config
2. **Persist**: Run metadata + config snapshot under `DATA_DIR/runs/{id}`
3. **Queue**: Job starts when under `MAX_CONCURRENT_RUNS`
4. **Execute**: `SynapseRunner.run()` → `output/` artifacts
5. **Summarize**: Report summary written to `meta.json`
6. **Consume**: UI, JSON API, artifact download, share token
