# CodePulse Azure DevOps Pipelines Extension

100% Free open-source Azure Pipelines task for **Azure DevOps Cloud (`dev.azure.com`)** and **Azure DevOps Server**.

## Quick Pipeline Snippet

```yaml
- task: CodePulseReview@3
  inputs:
    mode: 'debate'
    aiProvider: 'pollinations-free'
    failOnBlocker: true
  env:
    CODEPULSE_AI_API_KEY: $(CODEPULSE_AI_API_KEY)
    AZURE_DEVOPS_TOKEN: $(System.AccessToken)
```
