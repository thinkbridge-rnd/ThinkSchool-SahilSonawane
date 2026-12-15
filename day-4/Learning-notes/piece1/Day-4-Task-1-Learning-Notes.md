# Day 4 -- Task 1: CI with GitHub Actions + Required Status Check

## 1. What was the goal?

Every time code is pushed, GitHub should **build it and run all the tests
automatically**, and `main` should **refuse a merge when CI is red**.

Requirements from the task:

-   File: `.github/workflows/ci.yml`.
-   Runs on a **push to any branch** and on **PRs to `main`**.
-   Steps: checkout → set up .NET 10 → `dotnet restore` →
    `dotnet build --no-restore` → `dotnet test --no-build` with a TRX logger
    and `XPlat Code Coverage`.
-   Upload test results and coverage as **artifacts**.
-   **Fail the job** if any test fails or line coverage is **below 70%**.
-   Branch protection on `main`: a PR can't merge without green CI.

Result: 96 tests pass (43 unit, 19 API, 34 SQL Server integration), with
**90.5% line coverage**.

Green run: https://github.com/sahilsb09/thinkbridge-thinkschool-sahil/actions/runs/48473384811

## 2. Why this matters, in one line each

-   **CI** = "it works on my machine" is checked on a clean machine every time.
-   **Coverage gate** = untested code can't creep in without someone noticing.
-   **Required status check** = nobody (not even the repo owner) can merge red
    code into `main`. That is the "refuses to merge red CI" behaviour.

## 3. The pipeline, step by step

| Step | What it does | Why it's there |
|---|---|---|
| `on: push: branches: ['**']` | Runs on a push to any branch | Feedback on every push, not just on PRs |
| `on: pull_request: branches: [main]` | Runs on PRs into `main` | This is the run branch protection looks at |
| `runs-on: ubuntu-latest` | Fresh Linux machine | Has Docker, which Testcontainers needs |
| `working-directory: day-4/piece1` | All commands run in that folder | The repo has many projects; this points at the one solution |
| `actions/checkout@v4` | Downloads the repo onto the runner | The runner starts empty |
| `actions/setup-dotnet@v4` (10.0.x) | Installs the .NET 10 SDK | Projects target `net10.0` |
| `dotnet restore` | Downloads NuGet packages | Done once; later steps skip it |
| `dotnet build --no-restore -c Release` | Compiles | `--no-restore` = don't download again |
| `dotnet test --no-build -c Release ...` | Runs tests, writes `.trx` + coverage XML | `--no-build` = use the build from the step before |
| Merge coverage (ReportGenerator) | Combines 3 coverage files into 1 report | Each test project writes its own file |
| Upload artifacts (`if: always()`) | Saves `.trx` and the HTML report | Reports are uploaded **even when tests fail** |
| Publish report links | Writes links + coverage table on the run page | Reviewers find everything in one place |
| Enforce minimum coverage | Reads `Summary.json`, exits 1 if < 70 | The actual 70% gate |

## 4. What I learned (practical points)

### CI / workflow

1.  **`dotnet restore` needs exactly one project or solution in the folder.**
    The repo had no `.sln`, so I added `Quotes.slnx` in `day-4/piece1`.
    Without it: *"MSB1011: more than one project file"*.
2.  **`LogFileName=test-results.trx` overwrites itself** when the solution has
    3 test projects. Only one `.trx` survives. `LogFilePrefix=test-results`
    gives each project its own file.
3.  **`--collect:"XPlat Code Coverage"` only measures; it never fails the build.**
    The 70% check is a separate step that I had to write.
4.  **Coverage from several test projects must be merged.** The unit tests
    alone cover part of the code; the integration tests cover the rest.
    ReportGenerator merges them into one number.
5.  **`--no-build` must use the same configuration as the build.** Build is
    `Release`, so test is `Release` too, or it looks for DLLs that don't exist.
6.  **`if: always()`** runs a step even after an earlier step failed. Without
    it, a failed test run uploads nothing, just when you most need the report.
7.  **A step can read another step's output** with an `id`:
    `steps.upload-coverage.outputs.artifact-url` gave me the download link.
8.  **`$GITHUB_STEP_SUMMARY`**: anything written to this file shows up as
    Markdown on the run's summary page.
9.  **Test locally first.** I ran the exact CI commands on my machine before
    pushing; that's how I found the `.trx` overwrite bug.

### Branch protection

1.  **The branch pattern is the branch you merge *into*** (`main`), not the
    branch you push to (`master`). Protecting `master` would have blocked my own
    pushes.
2.  **A status check only appears in the settings list after it has run once.**
    Push the workflow first, then set up the rule.
3.  **"Require approvals" defaults to 1.** When working alone, that blocks
    every PR forever, because you can't approve your own PR. Set it to 0.
4.  **"Do not allow bypassing"** matters: without it, an admin sees a
    "merge anyway" button and the rule means nothing.
5.  **Prove the rule works:** break a test → PR goes red → merge blocked →
    fix → green → merge allowed. Screenshot both states.
6.  **A protected branch that doesn't exist protects nothing.** `main` had
    been deleted on GitHub. I recreated it from the last green commit:
    `git push origin ceea285:refs/heads/main`.

### Git habits

1.  **`git add .` adds everything**, including notes, stray `quote.json`
    files and a nested Git repo. Use `git add <path>` instead.
2.  **`git reset`** (no flags) un-stages everything and keeps the files.
3.  **"adding embedded git repository"** means a folder has its own `.git`.
    Git stores a pointer, not the files; clones get an empty folder.
4.  **A PR from `master` to `main` updates itself** when I push to `master`.
5.  Merging a PR into a side branch (`day-3-pr-base`) **does not change `main`**.

## 5. What would break this?

| If someone... | What happens | How to fix / avoid |
|---|---|---|
| Renames the job `build-and-test` | Branch protection waits forever for a check that never comes; **every PR is blocked** | Keep the name, or update the required check in Settings → Branches |
| Moves the project out of `day-4/piece1` | Restore fails: *"no project or solution file found"* | Update `working-directory` and the artifact paths |
| Adds a second `.sln`/`.slnx` to `day-4/piece1` | Restore fails: *"more than one project or solution file"* | Keep one solution, or name it: `dotnet restore Quotes.slnx` |
| Adds a new test project but not to `Quotes.slnx` | Its tests **silently never run** in CI | `dotnet sln Quotes.slnx add <path>` |
| Builds `Debug` but tests `Release` (or the reverse) | `--no-build` finds no DLLs → test step fails | Same `--configuration` on both |
| Removes `coverlet.collector` from a test project | No coverage file for it → coverage drops or the merge step finds nothing | Keep the package in every test project |
| Removes `if: always()` from the uploads | A red run uploads **no reports**, so you can't see why it failed | Keep `if: always()` on upload/summary steps |
| Writes lots of code without tests | Coverage falls below 70% → job fails | Add tests (that's the point of the gate) |
| Docker isn't available (e.g. `runs-on: windows-latest`) | Testcontainers can't start SQL Server → integration tests fail | Stay on `ubuntu-latest` |
| SQL Server image download is slow / Docker Hub limits | Run hits `timeout-minutes: 20` or fails pulling the image | Re-run; raise the timeout if it keeps happening |
| Changes `dotnet-version` to 8.0.x | Build fails: projects target `net10.0` | Match SDK to `TargetFramework` |
| Turns on "Require approvals" again (solo repo) | "Review required"; no PR can merge | Approvals = 0, or add a reviewer |
| Unticks "Do not allow bypassing" | Admin can merge red PRs; the rule is no longer enforced | Keep it ticked |
| Deletes `main` on GitHub | The rule protects nothing | Recreate `main`, the rule applies again |
| Makes the repo private on a free plan | Rule is saved but **not enforced** | Keep public, or use a paid plan |
| Copilot auto-fix on a deliberately red PR | Copilot may push its own "fix" commit | Turn auto-fix off for that PR, or be quick |
| Waits more than 90 days | Artifact download links stop working | The run page and coverage table stay; re-run if needed |
| Uses `git add .` in this repo | Notes, stray files and the nested `day-2` repo end up in a commit | `git add <path>`, then `git status` before committing |

## 6. How to check it still works

1.  Push to `master` → **Actions → CI** shows a green run.
2.  Run page shows the **Reports** table and the **coverage table**.
3.  Artifacts section lists `test-results` and `coverage-report`.
4.  Open a PR `master → main` with a broken test → merge button blocked.
5.  To test the coverage gate: set `COVERAGE_THRESHOLD: 95` → run fails at
    "Enforce minimum line coverage". Set it back to 70.

## 7. Quick questions to test myself

-   **Why `--no-restore` and `--no-build`?** Each step reuses the previous
    one's work: faster, and it tests exactly what was built.
-   **Why does coverage need its own step?** Coverlet collects numbers; it has
    no pass/fail rule.
-   **Why protect `main` and not `master`?** `main` is where PRs merge into;
    `master` is my working branch where I push directly.
-   **What makes the merge button disabled?** The required `build-and-test`
    check isn't green (failed or still running).
-   **Where's the coverage report?** The run's summary page (table) and the
    `coverage-report` artifact (full HTML; open `index.html`).



# **Day 4 — Wire CI with GitHub Actions**

This task is about **automating your build, tests, and code-quality checks whenever you push code or create a Pull Request.**

The main goal is:

> Don't depend on remembering to run tests manually. GitHub should automatically check your code and prevent a Pull Request from merging when the required checks fail.

Let's understand it step by step.

## **1. What is CI?**

CI stands for **Continuous Integration**.

Imagine you make a change to your Quotes API:

- You modify the login endpoint.
- You change the JWT authentication logic.
- You update a database migration.
- You push your code to GitHub.

How do you know your changes haven't broken something?

You could run tests manually, but you might forget.

CI solves this problem by automatically running checks whenever code is pushed or a Pull Request is created.

[EV ECU Firmware - STM32 & CAN Bus | Freelancer](https://images.openai.com/static-rsc-4/lx8Nc8hZYNfQy2whrMat3GO6p4M-uSubi-2-Ius3pgwC4_1R5tNEgw_evoo9OApq4A2l4qxvSsFyiJILd9QXiFbXnxIhfPGKzqB2id6vphUVEsJw91wDmHbxj3k73Y5-JPvVQ0yaR1RL0p-J43_-3hulvJbC6dNRw6skSJe9Bwg?purpose=inline)

[freelancer.in](https://www.freelancer.in/u/rohithrk1/portfolio/ev-ecu-firmware-stm32-can-bus-13923060?utm_source=chatgpt.com)

For example:

```
You change code
      |
      v
Push to GitHub
      |
      v
GitHub Actions starts
      |
      v
Restore dependencies
      |
      v
Build project
      |
      v
Run tests
      |
      v
Check code coverage
      |
      v
Pass or Fail
```

## **2. What is GitHub Actions?**

[Phase 5: Setting up CI/CD with Github Actions | Cloud Connections](https://images.openai.com/static-rsc-4/EtjTqatLhTQ4emhM-y4Stkjuc5ub0rUWQCfQAOIvT7l0pgs8Oc-4JIirAvq1K1bdX4Y9LkGbE-aN81YYWxwhru716W-y9hZ0U5L3FVGvNrIbG1OzF7IjsJx3o3dXtgNN0Unw34Nzz5_eksWfem8pNzB1F0_NZnBMCOPdnTMOhL8?purpose=inline)

**GitHub Actions**

A GitHub automation platform that runs workflows for your repository.

Official documentation: [GitHub Actions](https://docs.github.com/en/actions?utm_source=chatgpt.com)

It can automatically:

- Build your application.
- Run unit tests.
- Run integration tests.
- Check code coverage.
- Upload test reports.
- Deploy your application.

In this assignment, you are using it for CI, not deployment.

## **3. What is&#x20;**`.github/workflows/ci.yml`**?**

This is the file where you define your CI workflow.

Your repository should have a structure like this:

```
Thinkschool/
│
├── .github/
│   └── workflows/
│       └── ci.yml
│
├── day-1/
├── day-2/
├── day-3/
│
└── ...
```

Important terms:

- `.github`: GitHub-specific repository configuration.
- `workflows`: Folder containing automation workflow files.
- `ci.yml`: YAML file defining your CI process.

**What is YAML?**

YAML is a human-readable format for configuration.

It uses indentation to represent structure.

For example:

```
name: CI

on:
  push:
    branches:
      - '**'
```

This says:

- Workflow name is CI.
- Run the workflow when code is pushed.
- The `**` pattern matches branches generally, including branches with slashes.

## **4. Understand the triggers**

Your assignment requires two triggers.

**Trigger 1: Push to any branch**

Whenever you push a commit to a branch, GitHub Actions runs.

Example:

```
master
  |
  v
Push commit → CI runs

feature/auth
  |
  v
Push commit → CI runs

feature/testing
  |
  v
Push commit → CI runs
```

**Trigger 2: Pull Request to main**

Whenever you create or update a Pull Request targeting `main`, CI runs.

Example:

```
feature/auth
      |
      | Pull Request
      v
     main
      |
      v
   CI runs
```

Why both?

- Push trigger checks your branch as you work.
- Pull Request trigger checks the proposed changes before merging.

## **5. Understand each CI step**

Your assignment gives this sequence:

### **Step 1 — Checkout**

```
- uses: actions/checkout@v4
```

**Checkout means downloading your repository's code into the GitHub Actions runner.**

The runner is the machine that executes your workflow.

Without checkout, the runner would not have your source code.

### **Step 2 — Setup .NET 10**

```
- uses: actions/setup-dotnet@v4
  with:
    dotnet-version: '10.0.x'
```

This installs or makes the required .NET SDK available in the runner.

Why?

Your application uses .NET 10, so CI should build and test using the correct SDK version.

Remember:

- SDK = tools to develop, build and test .NET applications.
- Runtime = environment needed to execute .NET applications.

### **Step 3 — Restore dependencies**

```
- run: dotnet restore
```

Restore downloads the NuGet packages required by your projects.

For example:

- Entity Framework Core.
- Microsoft.AspNetCore.Mvc.Testing.
- xUnit.
- Testcontainers.MsSql.
- Other dependencies.

Think of it as preparing all the required libraries before building.

### **Step 4 — Build the project**

```
- run: dotnet build --no-restore
```

Build compiles your source code.

It checks for issues such as:

- Syntax errors.
- Missing references.
- Type errors.
- Compilation errors.

Why `--no-restore`?

Because you already restored dependencies in the previous step.

There is no need to repeat that work.

### **Step 5 — Run tests**

```
- run: dotnet test --no-build --logger "trx;LogFileName=test-results.trx" --collect:"XPlat Code Coverage"
```

Let's break this down.

| Command               | Meaning                               |
| --------------------- | ------------------------------------- |
| `dotnet test`         | Execute tests                         |
| `--no-build`          | Don't rebuild; use the previous build |
| `--logger`            | Generate a test result report         |
| `trx`                 | Test results file format              |
| `LogFileName`         | Name the report `test-results.trx`    |
| `--collect`           | Collect additional test information   |
| `XPlat Code Coverage` | Collect cross-platform code coverage  |

**What is a TRX file?**

TRX is a test-results file format used by Microsoft's test platform.

It records information such as:

- Which tests passed.
- Which tests failed.
- Error messages.
- Test execution information.

**What is code coverage?**

Code coverage measures how much of your application code was executed during tests.

Example:

Imagine your application has 100 executable lines.

Your tests execute 80 of them.

Your approximate line coverage is:

\\[ \text{Coverage}=\frac{80}{100}\times100=80\\% \\]

**Example coverage result**

Line coverage

# **80%**

80 lines covered

20 not covered

Above 70% threshold

Important: Code coverage does not tell you whether your tests are good. It only tells you which code was executed.

## **6. What does "Fail if coverage is below 70%" mean?**

Your assignment requires a minimum coverage of 70%.

For example:

| Coverage | Expected result |
| -------- | --------------- |
| 90%      | Pass            |
| 75%      | Pass            |
| 70%      | Pass            |
| 65%      | Fail            |
| 40%      | Fail            |

But here's an important detail:

**Collecting coverage is not the same as enforcing a coverage threshold.**

The `--collect:"XPlat Code Coverage"` command generates coverage data. It does not automatically fail the job just because coverage is below 70%.

You need an additional coverage-reporting/checking step.

One common approach is to use ReportGenerator to convert the Cobertura report into a summary and enforce the threshold, or use an appropriate coverage tool that supports a minimum threshold.

Also decide what the 70% applies to:

- All production code?
- Only the API project?
- All projects combined?
- Line coverage or branch coverage?

For this assignment, confirm the expected scope with your mentor rather than assuming.

## **7. What are artifacts?**

Artifacts are files generated by a workflow that you can download later.

For this task, you need to upload:

1. Test results (`.trx`).
2. Coverage reports (for example, `coverage.cobertura.xml`).

Why upload them?

Imagine CI fails.

You can open the workflow run and download its reports to investigate:

- Which test failed?
- What exception occurred?
- Which code was covered?
- Where is coverage low?

GitHub provides an artifact-upload action for this.

Official documentation: [Upload workflow artifacts](https://github.com/actions/upload-artifact?utm_source=chatgpt.com).

## **8. What is branch protection?**

This is one of the most important parts of your assignment.

Suppose your `main` branch contains stable code.

You create a Pull Request with a broken change.

CI runs and fails.

But if GitHub allows you to merge anyway, the automation has not really protected your main branch.

Branch protection lets you require successful status checks before merging.

[Balthazar - Blog – Preventing a pull request from being merged until it's safe](https://images.openai.com/static-rsc-4/fRi6ooAs5meTh1v2quELcAHyZuJ0951Sj22elrieeeqrA4Xk5UzstZ8_bTPEiLWdchqfgugyAD2HlvZw_mdd-MRxIvjt3INTWfiNnmCL3_7hPGdsoRYfKJiNBppHuKSuHTdo-_qGmLTRO5n6EqU2To5We_MWGPrRJMMlM-Hgt5k?purpose=inline)

[blog.balthazar-rouberol.com](https://blog.balthazar-rouberol.com/preventing-a-pull-request-from-being-merged-until-its-safe?utm_source=chatgpt.com)

You configure this in GitHub:

1. Open your repository.
2. Go to **Settings**.
3. Select **Branches** or the repository's branch rules section.
4. Create a branch protection rule or ruleset for `main`.
5. Enable **Require status checks to pass before merging**.
6. Select the CI status check produced by your workflow.
7. Save the rule.

Official guide: [Managing protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches?utm_source=chatgpt.com).

**Important:** Run the workflow at least once before selecting its status check, so GitHub can discover the check name. Make sure you select the correct required check.

## **9. What does "Refuses to merge red CI" mean?**

This is the competency your mentor wants you to demonstrate.

Consider this example:

**Pull Request: Add quote authorization**

CI build

Passed

Integration tests

Failed

Coverage

Passed

**Merge blocked**

The required integration-test status check is red, so GitHub prevents merging.

This means you don't ignore failed tests just to merge your code.

You investigate the failure, fix the issue, push again, and wait for CI to pass.

That is the behaviour your mentor wants to see.

## **10. How the complete workflow looks**

[How to Automate .NET Core Builds with GitHub Actions | Learn .NET Core posted on the topic | LinkedIn](https://images.openai.com/static-rsc-4/8lc-7-I8Zd7V4PbKXNfHSp3kdPR7zi5ay_dmz667D4-LmHCmQRQqY93xLygfcj9NRid9ogAE5jpuG7I_IIjz9eHwe8oTNbUDSWqKQ_VABj6gDfwkmlcenbAroDxoQwMYzEXlfxlyEsVSbvnnQOHzfG3K6XwW0LDVnzf5DlY1cPA?purpose=inline)

[linkedin.com](https://www.linkedin.com/posts/learn-dotnet-core_github-actions-for-net-core-automate-activity-7386745432556826624-fALo?utm_source=chatgpt.com)

```
Developer pushes code
        |
        v
GitHub Actions starts
        |
        v
Checkout repository
        |
        v
Setup .NET 10
        |
        v
Restore packages
        |
        v
Build application
        |
        v
Run tests
        |
        v
Collect code coverage
        |
        v
Check minimum 70%
        |
        v
Upload reports
        |
        v
    CI result
      /   \
     /     \
   Pass    Fail
    |       |
    v       v
 PR can    PR merge
 proceed   blocked
```

## **11. What could break?**

- Incorrect YAML indentation can prevent the workflow from starting.
- Wrong .NET SDK version can cause build failures.
- Missing project references or dependencies can cause restore failures.
- Compilation errors can fail the build.
- Failing tests can fail CI.
- Incorrect coverage-report paths can prevent artifact uploads.
- A missing threshold-check step can allow coverage below 70%.
- Selecting the wrong required status check can leave the actual CI check unenforced.
- A workflow that runs only on pushes but not PRs to `main` misses an important trigger.

## **12. Interview questions**

**Q1. What is CI?**

CI automatically builds and tests code whenever developers push changes or create Pull Requests.

**Q2. Why use GitHub Actions?**

It automates development workflows directly inside GitHub.

**Q3. What is the difference between restore and build?**

Restore downloads dependencies. Build compiles the source code.

**Q4. What is code coverage?**

It measures how much of the code is executed by tests.

**Q5. Does 80% coverage mean the application is bug-free?**

No. Coverage measures execution, not the quality or correctness of tests.

**Q6. What is a branch protection rule?**

A rule that protects a branch by enforcing conditions such as successful CI checks before merging.

**Q7. What is an artifact?**

A file generated by a workflow that can be saved and downloaded, such as a test report or coverage report.

## **13. Quick knowledge check**

**Test your understanding**

0/5 answered

**1. When should this CI workflow run?**

Only when main is updated

On pushes to any branch and PRs targeting main

Only when tests fail



**2. What does dotnet restore do?**

Downloads project dependencies

Runs unit tests

Deploys the API



**3. Does XPlat Code Coverage automatically enforce 70%?**

Yes

No, it collects coverage; a separate threshold check is needed



**4. Why upload TRX and coverage files?**

To deploy the application

To inspect test results and coverage after the workflow

To install .NET



**5. What should happen when a required CI check fails?**

Merge anyway

Ignore the check

Block the merge until it passes



Submit answers

## **14. Your practical implementation plan**

Since your Quotes API already has integration tests and GitHub Actions experience, don't create a completely new workflow without checking what you have.

Follow this order:

1. Inspect your existing `.github/workflows/` files.
2. Understand which solution and test projects should run.
3. Create or update `.github/workflows/ci.yml`.
4. Test the workflow with a push.
5. Verify that TRX and coverage artifacts are uploaded.
6. Verify that coverage below 70% fails the job.
7. Configure `main` branch protection.
8. Create a test PR and confirm that failed CI blocks merging.

**One important question before implementation:** Does your current repository already have a `ci.yml`, or are you creating it for the first time?