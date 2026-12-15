# **Day 1 – Task 1: Tools Check and Development Environment Setup**

Let's start your Week 1 revision.

This task looks simple because it mainly involves installing software and checking versions. But it is an important first step in software development.

The goal is to make sure your computer has all the tools required to develop, run, test, and manage applications.

## **1. Understand the task**

Your assignment asks you to:

1. Install the required development tools if they are not already installed.
2. Check that every tool is working.
3. Verify the installed versions using terminal commands.
4. If any tool produces an error, investigate it instead of randomly trying commands.

**Why do we need this task?**

Imagine you start developing a .NET application, but your computer doesn't have the .NET SDK. You won't be able to build or run the application.

Similarly:

- Without Node.js, you cannot run Node.js or TypeScript projects.
- Without Git, you cannot manage source-code versions.
- Without VS Code, you don't have the editor used for this training.
- Without the required AI coding tools, you cannot follow the intended AI-assisted workflow.

The purpose is to prepare a working development environment before starting actual development.

## **2. Important tools and concepts**

Let's understand each tool and why we need it.

[Adrijan Mahmuti - Software Developer in North Macedonia](https://images.openai.com/static-rsc-4/uM2ZUOokhGrde6EGrZugRoFct5iwVpH5KrlrQn6fAApDfUCIiWklV3xGCP81-TVohdoMi8dmsnQlBAf1tf7f4RjTpD59O2zrrl1t8qNDUL_XymZ6kDw6piqZoMMCDG_PWvKlq3UFR28DnElXivrceDGzx3S6PbJoamEKVgeHGdE?purpose=inline)

**1. .NET SDK 10**

.NET is a development platform used to build backend applications, APIs, web applications, and more.

The SDK provides tools to create, build, run, and test .NET applications.

Example: We use `dotnet` commands to create and run our Quotes API.

[Order in which task execute when we compte i/o operation, event loop, timers, microtasks and why in Nodejs? | by Himanshu Joshi | Medium](https://images.openai.com/static-rsc-4/3ZGTUp11PWBfUHIonXeo3ReQPu2wc9Rk02B_mv-v0080lppLxJxrAEzICP3DK25FK4A6jYWAozI_Jyqo-hjtg7KltI9jQ2i9Qix9w8XWz-W-HgpyWTGmB873A-9dY3NTgbFi-_7Tv8VJ0U5Z9PTqF-nWBLRQqzQVuOOxE-n2B9Y?purpose=inline)

**2. Node.js 24**

Node.js allows JavaScript to run outside the browser.

It is commonly used for backend development, frontend tooling, and running TypeScript tools.

[File:Git icon.svg - Wikimedia Commons](https://images.openai.com/static-rsc-4/IrhW-hQw0uNuKGCYy9UPt6fXi2J3_20PHhQs5-_KGhNvp6XguczdxHFkWqNF1U8oiYVGMRINQPdb7T9b2uDFvenjB4BQJr0EoDCv2JdJpXg30htSm8ewDnsUpAv1u1B-8lvMh4laFnCphYKxZBpfRe5sTXEO_vXv2bfYZDgVIl0?purpose=inline)

**3. Git**

Git is a version control system.

It tracks code changes and helps developers work with branches, commits, and collaboration.

[precis0x (@precisox) on X](https://images.openai.com/static-rsc-4/6UGebdew9WxthPsgkQBRJ_JmTfWW_y7agnczvltWrIQT3Fya6scbDbI6iPx5bLk5AYaAZn6vZ0m2arJ8MWgkkjeh-UTDFj7T_xmY-oHzvDmme3uha0Wp-xi3VPGSmRx9jEKG5QFBxu5oc1sgdei7nH2rGCbyU3I1ifuv0lVXmu0?purpose=inline)

**4. VS Code**

A code editor used to write and manage application code.

The C# Dev Kit extension provides C# project support, code navigation, debugging, and testing features.

[GitHub 코파일럿 AI 코딩 라이선스 구독: Pro/Business 플랜 정품 보장](https://images.openai.com/static-rsc-4/eLjHBMbzNpunLWb5Zp2LEu5ihqSbRBmWja5idXhF7SSh_SPWWVWsrzshQDjB7I0BYfi_3hnAfY6DiOUCu6NQJUsACMKi7wgZjg7kg5RTXRv33uvf-UFmOYPhA-dqW9n0ebpDIyAWOj60dqcmGMigk2Zg2wFXSVAUowReGXDq4D4?purpose=inline)

**5. GitHub Copilot**

An AI coding assistant that helps developers write code, understand code, and suggest improvements.

[Bull Theory (@BullTheoryio) on X](https://images.openai.com/static-rsc-4/oKGxWNBt7fGvBVhXCj1CTv6SLDyoM6iYaL4pEMURc-RYZ4e-YKsqEkVDtejidr9h-1XfEvVRkIK2bJtp5pT399kk-eVfXcnvqvJu18PGx9wqoWX1kONWEnSth9Jthqef7EDVpeLogBpp8Vn0L8dUoZsJ2VecusLkcI8_MHSxEn8?purpose=inline)

**6. Claude Code**

An AI coding tool that can understand a codebase, help modify files, debug problems, and perform development tasks.

## **3. How to implement this task**

The assignment asks us to install tools and verify their versions.

These are the commands used in Windows PowerShell:

| Tool        | Command            | Purpose                      |
| ----------- | ------------------ | ---------------------------- |
| .NET SDK    | `dotnet --version` | Check SDK version            |
| Node.js     | `node --version`   | Check Node version           |
| Git         | `git --version`    | Check Git version            |
| VS Code     | `code --version`   | Check editor version         |
| Claude Code | `claude --version` | Check Claude Code version    |
| Copilot     | VS Code Extensions | Check extension is installed |

**Important distinction:**

- Installation means making the software available on your computer.
- Version verification means checking that the software is installed and accessible from your terminal.
- If a command says "not recognized", it could mean the software is missing or its PATH configuration is incorrect.

### **What is PATH?**

PATH is a Windows environment variable that tells your terminal where to find executable programs.

For example, when you type `git --version`, Windows searches the available PATH locations to find Git.

## **4. What did you actually verify?**

From your earlier installation outputs, you verified these tools:

| Tool        | Your recorded version |
| ----------- | --------------------- |
| .NET SDK    | `10.0.115`            |
| Node.js     | `v24.23.0`            |
| Git         | `2.46.0.windows.1`    |
| VS Code     | `1.147.0`             |
| Claude Code | `2.1.337`             |

You also checked Angular CLI using `ng version`.

These are your previously recorded versions, not a claim that they are still the latest versions.

## **5. Important interview questions**

Try to understand these questions rather than memorising answers.

**Q1. What is the .NET SDK?**

The .NET SDK provides tools required to create, build, run, and test .NET applications.

**Q2. What is the difference between .NET SDK and .NET Runtime?**

- SDK: Used by developers to build applications.
- Runtime: Used to execute .NET applications.

**Q3. What is Node.js?**

Node.js is a JavaScript runtime that allows us to execute JavaScript outside a browser.

**Q4. What is Git?**

Git is a version control system that tracks changes in source code.

**Q5. What is the difference between Git and GitHub?**

- Git is the version control tool.
- GitHub is an online platform for hosting Git repositories and collaborating.

**Q6. What is VS Code?**

VS Code is a lightweight source-code editor that supports programming languages through extensions.

**Q7. What is PATH in Windows?**

PATH is an environment variable that helps Windows locate executable programs from the terminal.

**Q8. Why do we verify tool versions?**

To confirm that the required tools are installed and accessible, and to identify version compatibility problems.

## **6. What could break this setup?**

- Incorrect or missing software installation.
- PATH not configured properly.
- Incompatible SDK or package versions.
- Missing VS Code extensions.
- AI tool authentication or subscription issues.
- Terminal using an older environment configuration after installation.

## **7. Your revision notes**

You can save these key points in your `Day-1/Task-01.md` file:

## What I learned

1. Understood the purpose of .NET SDK, Node.js, Git, and VS Code.
2. Learned how to verify installed tools using version commands.
3. Understood the difference between SDK and Runtime.
4. Learned how Git helps track code changes.
5. Understood how AI coding tools help during development.
6. Learned what PATH means in Windows.

## What could break this?

1. Missing or incorrect software installation.
2. PATH configuration problems.
3. Incompatible software versions.
4. Missing extensions or AI tool authentication issues.

## **8. Test your understanding**

Before moving to Task 2, try answering these questions without looking above.

**Quick knowledge check**

4/4 answered

**1. What is the main purpose of the .NET SDK?**

To host websites

To build, run and test .NET applications

To manage Git branches

Correct

The .NET SDK provides the tools developers need to create, build, run and test applications.

**2. What is the difference between Git and GitHub?**

They are exactly the same

Git is a version control tool; GitHub hosts repositories online

GitHub is a programming language

Correct

Git tracks code changes locally and remotely; GitHub provides online repository hosting and collaboration.

**3. What does PATH do in Windows?**

Stores passwords

Finds executable programs when commands are run

Installs VS Code extensions

Correct

PATH tells Windows which folders to search for executable programs.

**4. Why do we run dotnet --version?**

To create an API

To check the installed .NET SDK version

To start a database

Correct

It checks which .NET SDK version the terminal can access.

Check my answers

## **Score: 4/4**

Try again

**Your goal for this task:** You should be able to explain why each tool is required, what it does, and how you verified that it works.

Once you're comfortable, send me **Day 1 – Task 2**.