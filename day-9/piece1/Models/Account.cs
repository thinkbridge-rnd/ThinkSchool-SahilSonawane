namespace IsolationLab.Models;

// One bank account. Small on purpose: this task is about timing between two
// sessions, not about performance.
//   Balance -> the value that is changed (dirty read, non-repeatable read)
//   Branch  -> the "set" that gets a new row (phantom read: "all Pune accounts")
//   Id      -> primary key, so an UPDATE ... WHERE Id = 1 locks exactly one row
public class Account
{
    public int Id { get; set; }

    public string Owner { get; set; } = "";

    public string Branch { get; set; } = "";

    public decimal Balance { get; set; }
}
