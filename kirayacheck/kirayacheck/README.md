# KirayaCheck
Needs: AWS account, AWS CLI (`aws configure`), AWS SAM CLI, Docker running.

    sam build
    sam deploy --guided

Stack name: kirayacheck. Region: ap-south-1. Accept creating IAM roles and the
image repository, and answer y when told the URL has no authentication.
Open the Url printed at the end.

The URL is public: set an AWS Budgets alert, and delete with `sam delete` when done.

## Labelling (data/test_clauses.csv)
type: Deposit, Lock-in, Notice period, Rent increase, Maintenance, Termination, Other
risk: high (one-sided or costly for the tenant), check (normal), none (type Other)
Remove names, addresses, phone and ID numbers first.
