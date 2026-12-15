# ThinkSchool – Software Engineering Program

[![CI](https://github.com/thinkbridge-rnd/ThinkSchool-SahilSonawane/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/thinkbridge-rnd/ThinkSchool-SahilSonawane/actions/workflows/ci.yml)

A collection of daily exercises, assignments, learning notes, and software engineering projects completed during the ThinkSchool Software Engineering Program.

## Repository Structure

| Folder | Description |
|---|---|
| `day-1/` | Day 1 exercises, tasks, and learning notes |
| `day-2/` | Day 2 exercises, tasks, and learning notes |
| `day-3/` | Day 3 tasks (authentication, authorization policies) and learning notes |
| `day-4/` | Day 4 tasks (CI, observability, alerts) and learning notes |
| `day-5/` | Day 5 development tasks and projects (containers, Azure deployment, resilience) |
| `day-7/` | Day 7 SQL tasks (joins and CTEs, window functions, set operators) and learning notes |
| `learning-notes/`, `piece1/` – `piece7/` | Day 2 task submissions and notes kept at the repository root |
| `.github/workflows/` | GitHub Actions CI configuration |

## Continuous Integration

This repository uses **GitHub Actions** to automate the build and test process.

The CI workflow:

- Runs automatically on pushes to branches.
- Runs on pull requests targeting `main`.
- Restores project dependencies.
- Builds the .NET application.
- Executes automated tests.
- Collects test results and code coverage.
- Generates a coverage report.
- Checks the configured code coverage threshold.
- Builds the container image.

### CI Workflow Details

- **Workflow:** CI
- **Workflow file:** `.github/workflows/ci.yml`
- **Job:** `build-and-test`
- **Project built and tested:** `day-5/piece6` (Quotes API and its test projects)
- **Platform:** GitHub Actions – Ubuntu
- **.NET version:** .NET 10
- **Coverage threshold:** 80%

The CI badge at the top displays the latest workflow status for the `main` branch. Green indicates success.

## Technologies

- C#
- .NET 10
- SQL
- Git and GitHub
- GitHub Actions
- Docker

## Getting Started

Clone the repository:

```bash
git clone https://github.com/thinkbridge-rnd/ThinkSchool-SahilSonawane.git
```

Navigate to the project:

```bash
cd ThinkSchool-SahilSonawane
```

## Contribution Workflow

1. Create a feature branch.
2. Implement your changes.
3. Commit and push your branch.
4. Open a pull request targeting `main`.
5. Ensure all required CI checks pass before merging.

---

**Maintained as part of the ThinkSchool Software Engineering Program.**
