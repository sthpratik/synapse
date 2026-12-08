# Sequence Diagrams

Visual representation of Synapse's key workflows and interactions.

## Load Test Execution Flow

```mermaid
sequenceDiagram
    participant User
    participant CLI
    participant Validator
    participant Generator
    participant K6
    participant Output

    User->>CLI: synapse run
    CLI->>Validator: Load & validate config
    Validator-->>CLI: Config valid
    CLI->>Generator: Generate parameters
    Generator-->>CLI: Parameters ready
    CLI->>Generator: Generate K6 script
    Generator-->>CLI: Script created
    CLI->>K6: Execute load test
    K6-->>Output: Write results
    K6-->>CLI: Test complete
    CLI->>Output: Generate reports
    Output-->>User: Display summary
```

## Construct Mode Flow

```mermaid
sequenceDiagram
    participant Config
    participant ParamGen
    participant URLBuilder
    participant K6Script

    Config->>ParamGen: Read parameters
    loop For each parameter type
        ParamGen->>ParamGen: Generate values
    end
    ParamGen->>URLBuilder: Pass parameters
    URLBuilder->>URLBuilder: Build dynamic URLs
    URLBuilder->>URLBuilder: Apply encoding
    URLBuilder->>K6Script: Inject URLs
    K6Script-->>K6Script: Ready for execution
```

## Batch Mode Flow

```mermaid
sequenceDiagram
    participant Config
    participant CSVReader
    participant URLValidator
    participant K6Script

    Config->>CSVReader: Load CSV file
    CSVReader->>CSVReader: Parse URLs
    CSVReader->>URLValidator: Validate URLs
    URLValidator-->>CSVReader: URLs valid
    CSVReader->>K6Script: Inject URLs
    K6Script-->>K6Script: Ready for execution
```

## Comparison Workflow

```mermaid
sequenceDiagram
    participant User
    participant CLI
    participant LoadTest
    participant Comparator
    participant Fetcher
    participant Analyzer
    participant Report

    User->>CLI: synapse run --compare
    CLI->>LoadTest: Execute load test
    LoadTest->>LoadTest: Generate URLs
    LoadTest-->>CLI: URLs generated
    CLI->>Comparator: Start comparison
    
    loop For each URL pair
        Comparator->>Fetcher: Fetch from baseUrl
        Fetcher-->>Comparator: Response 1
        Comparator->>Fetcher: Fetch from baseUrl2
        Fetcher-->>Comparator: Response 2
        Comparator->>Analyzer: Compare responses
        Analyzer-->>Comparator: Similarity score
    end
    
    Comparator->>Report: Generate report
    Report-->>User: CSV + JSON results
```

## Standalone Comparison Flow

```mermaid
sequenceDiagram
    participant User
    participant CLI
    participant CSVReader
    participant Fetcher
    participant Comparator
    participant Report

    User->>CLI: synapse compare --file urls.csv
    CLI->>CSVReader: Load CSV
    CSVReader-->>CLI: URL pairs
    
    loop For each URL pair
        CLI->>Fetcher: Fetch URL1
        Fetcher-->>CLI: Response 1
        CLI->>Fetcher: Fetch URL2
        Fetcher-->>CLI: Response 2
        CLI->>Comparator: Compare
        Comparator-->>CLI: Result
    end
    
    CLI->>Report: Generate report
    Report-->>User: Results
```

## Parameter Generation Flow

```mermaid
sequenceDiagram
    participant Config
    participant IntGen
    participant StrGen
    participant ArrGen
    participant CSVGen
    participant Encoder

    Config->>Config: Detect parameter types
    
    alt Integer Parameter
        Config->>IntGen: Generate random int
        IntGen-->>Config: Integer value
    else String Parameter
        Config->>StrGen: Generate random string
        StrGen-->>Config: String value
    else Array Parameter
        Config->>ArrGen: Select from array
        ArrGen->>Encoder: Encode value
        Encoder-->>Config: Encoded value
    else CSV Parameter
        Config->>CSVGen: Load from CSV
        CSVGen->>Encoder: Encode value
        Encoder-->>Config: Encoded value
    end
```

## MCP Integration Flow

```mermaid
sequenceDiagram
    participant LLM
    participant MCP
    participant Synapse
    participant K6
    participant Results

    LLM->>MCP: Natural language request
    MCP->>MCP: Parse intent
    MCP->>Synapse: Generate config
    Synapse->>Synapse: Validate config
    Synapse->>K6: Execute test
    K6-->>Results: Write results
    Results-->>MCP: Test summary
    MCP-->>LLM: Formatted response
```

## Quick Test Flow

```mermaid
sequenceDiagram
    participant User
    participant CLI
    participant Generator
    participant K6
    participant Output

    User->>CLI: synapse test --url X --concurrent Y
    CLI->>Generator: Generate minimal config
    Generator->>Generator: Create K6 script
    Generator->>K6: Execute test
    K6-->>Output: Write results
    Output-->>User: Display summary
    CLI->>CLI: Cleanup temp files
```

## Validation Flow

```mermaid
sequenceDiagram
    participant User
    participant CLI
    participant Validator
    participant Schema

    User->>CLI: synapse validate
    CLI->>Validator: Load config
    Validator->>Schema: Check structure
    Schema-->>Validator: Structure valid
    Validator->>Validator: Check parameters
    Validator->>Validator: Check execution mode
    Validator->>Validator: Check K6 options
    
    alt Valid Config
        Validator-->>User: ✓ Config valid
    else Invalid Config
        Validator-->>User: ✗ Errors found
    end
```

## Error Handling Flow

```mermaid
sequenceDiagram
    participant Component
    participant ErrorHandler
    participant Logger
    participant User

    Component->>Component: Operation fails
    Component->>ErrorHandler: Throw error
    ErrorHandler->>Logger: Log error details
    ErrorHandler->>ErrorHandler: Format error message
    ErrorHandler-->>User: Display friendly error
    
    alt Recoverable Error
        ErrorHandler->>Component: Retry operation
    else Fatal Error
        ErrorHandler->>User: Exit with code
    end
```
