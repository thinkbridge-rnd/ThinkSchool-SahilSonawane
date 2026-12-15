# **Day 1 – Task 2: Hello in Two Languages (C# and TypeScript)**

This task is about writing the same small program in two different programming languages: **C# and TypeScript**.

The main purpose is not printing your name. It is to understand how different languages and runtimes work, and what differences you observe when running them.

## **1. Understand the task**

You need to create two programs:

- One using C# with .NET.
- Another using TypeScript with Node.js.

Both programs should print your name in the terminal.

**Program 1: C#**

hello-cs/Program.cs

```
Console.WriteLine("Sahil Sonawane");
```

Output

```
Sahil Sonawane
```

**Program 2: TypeScript**

hello-ts/hello.ts

```
console.log("Sahil Sonawane");
```

Output

```
Sahil Sonawane
```

Both programs produce the same output, but the way we prepare and run them is different.

## **2. Important concepts to understand**

### **A. What is C#?**

C# is a programming language developed by Microsoft.

It is commonly used for:

- Backend API development.
- Web applications.
- Desktop applications.
- Enterprise applications.

In our Thinkschool project, we use C# with ASP.NET Core to build backend APIs.

### **B. What is TypeScript?**

TypeScript is a programming language built on top of JavaScript.

It adds static typing to JavaScript, which helps developers catch certain errors earlier.

Example:

```
let age: number = 23;
```

Here, `number` tells TypeScript that `age` should contain a number.

### **C. What is a Runtime?**

A runtime provides the environment needed to execute a program.

- .NET Runtime executes .NET applications.
- Node.js Runtime executes JavaScript and, with Node 24, supports running TypeScript files directly.

**Simple example:** Your code is the instruction, and the runtime provides the environment to execute it.

### **D. What is a&#x20;**`.csproj`**&#x20;file?**

When you run:

```
dotnet new console --name hello-cs
```

.NET creates a project file named `hello-cs.csproj`.

It contains project configuration, such as:

- Target .NET version.
- Dependencies.
- Build settings.

C# uses this project file to manage the application.

### **E. Why doesn't Node 24 need a&#x20;**`.csproj`**&#x20;equivalent?**

For this small TypeScript example, Node 24 can execute the `.ts` file directly.

You don't need a separate TypeScript compilation command (`tsc`) for this exercise.

However, larger TypeScript projects often use `package.json` and `tsconfig.json` for dependencies and configuration.

## **3. How to implement this task**

### **C# implementation**

First, create a console project:

```
dotnet new console --name hello-cs
```

This creates the project structure and `Program.cs`.

Change the code to print your name:

```
Console.WriteLine("Sahil Sonawane");
```

Run it:

```
dotnet run
```

**What happens internally?**

1. .NET reads the project configuration.
2. It builds your C# code.
3. It generates the application output.
4. It executes the application.
5. You see your name in the terminal.

### **TypeScript implementation**

Create a folder named `hello-ts` and a file named `hello.ts`.

Write:

```
console.log("Sahil Sonawane");
```

Run:

```
node hello.ts
```

**What happens?**

1. Node.js reads the TypeScript file.
2. Node 24 handles supported TypeScript syntax directly.
3. It executes the program.
4. You see your name in the terminal.

## **4. Most important part: What did you observe?**

Important mentor feedback

Your mentor specifically wants your own observations, not textbook definitions.

Compare these things:

| Observation   | C#                         | TypeScript                                 |
| ------------- | -------------------------- | ------------------------------------------ |
| File          | `Program.cs`               | `hello.ts`                                 |
| Project setup | `dotnet new console`       | Create a folder and file                   |
| Configuration | `.csproj`                  | No project file needed for this exercise   |
| Run command   | `dotnet run`               | `node hello.ts`                            |
| Build process | .NET builds before running | Node 24 runs supported TypeScript directly |
| Output        | Prints your name           | Prints your name                           |

### **What might have surprised you?**

Think about these questions:

1. Did C# require more initial setup than TypeScript?
2. Did you notice that .NET created a `.csproj` file automatically?
3. Did Node 24 execute the `.ts` file without installing TypeScript separately or running `tsc`?
4. Did both programs produce the same output?
5. Did you encounter any errors or differences in execution time?

**Important:** These are points to investigate, not claims about what you personally observed.

## **5. Important interview questions**

| Question                                                         | Simple answer                                                                                                        |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| What is C#?                                                      | A programming language developed by Microsoft.                                                                       |
| What is TypeScript?                                              | JavaScript with additional static typing features.                                                                   |
| What is Node.js?                                                 | A runtime for executing JavaScript outside browsers.                                                                 |
| What is .NET?                                                    | A development platform for building and running applications.                                                        |
| What is a `.csproj` file?                                        | A file containing .NET project configuration.                                                                        |
| What is the difference between `dotnet run` and `node hello.ts`? | One runs a .NET project; the other runs a TypeScript file using Node.js.                                             |
| Does TypeScript need compilation?                                | Traditionally it is compiled to JavaScript; Node 24 can directly run supported TypeScript syntax by stripping types. |
| What is the difference between a compiler and runtime?           | A compiler transforms code; a runtime executes a program.                                                            |

## **6. What I learned and what could break this?**

### What I learned

1. Learned how to create and run a basic C# console application.
2. Learned how to create and execute a TypeScript file using Node.js.
3. Understood the purpose of `.csproj` in .NET projects.
4. Understood that Node 24 can run supported TypeScript files without a separate `tsc` step.
5. Learned that two languages can produce the same output but have different project setups and execution processes.

### What could break this?

1. Missing or incorrect .NET SDK or Node.js installation.
2. Incorrect file names or project structure.
3. Syntax errors in C# or TypeScript.
4. Using unsupported TypeScript syntax in Node.js.
5. Running commands from the wrong directory.

## **7. Your turn: Let's understand what you actually observed**

Your mentor specifically asked what surprised you when you ran both programs side by side.

I want you to answer these three questions in your own words:

**1. Which program required more setup?**

C# required more setup

TypeScript required more setup

Both were almost the same

**2. Did&#x20;**`node hello.ts`**&#x20;run without a separate&#x20;**`tsc`**&#x20;command?**

Yes

No

I don't remember

**3. What surprised you most?**

.NET created a `.csproj` file automatically.

Node.js ran the TypeScript file directly.

Both programs printed the same output despite different setups.

Nothing particular surprised me.

Submit my observations

We'll use your answers to prepare a short, genuine observation for your revision notes and interview preparation.