# Logging Guidelines

Read these guidelines before adding or changing log statements in first-party application, game, or tool code. Third-party packages and generated code are outside their scope.

## Purpose and precedence

Use logs to verify execution order, investigate user reports, eliminate warnings, inspect internal behavior, and analyze user experience. Choose the log category first, then follow its rules for language, format, and how long to keep the log statement.

Follow explicit project rules first, then these guidelines, then the logging framework's conventions.

## Common format

1. Use uppercase for all fixed English text in logs sent to users or compared automatically.
2. Use `{expression}` to interpolate every identifier or value determined at runtime, including variables, fields, object names, IDs, keys, accounts, nicknames, type names, paths, indices, states, sizes, counts, and times.
3. Prefer interpolated strings such as `$"..."` over string concatenation.
4. Preserve the original case of identifier values.
5. Every ordinary log entry must begin with `{actor}> ` in the final output. Supply the prefix at the call site or let a tagged logger add it automatically. Include it only once. Identify the system or instance that triggered the event by its object name, type name, user or session ID, connection name, controller name, or equivalent identifier. This rule excludes caught exceptions logged directly.
6. Separate a label from its value with ` : `, the actor from the event with `> `, and the previous state from the next with ` -> `.
7. End complete sentences about events or states with a period. Lists of values and structured headings may omit the period.
8. Never log passwords, authentication tokens, personally identifiable information, or other values that must stay out of reports and external storage.
9. Pass the caught exception `e` directly to the exception API without adding an actor or description. If an existing server logger requires a string, pass `e.ToString()` unchanged. Keep tags added automatically by an existing logger. Do not create a tag for the exception or decorate the message at the call site.

```csharp
Debug.Log($"{name}> ENABLED.");
Debug.Log($"{GetType().Name}> APP STEP : {_step} -> {value}");
Debug.LogWarning($"{GetType().Name}> NO HANDLERS : {request.GetType().Name}");
Debug.LogException(e);
```

In source code, `{}` distinguishes interpolated identifiers from fixed text. The braces do not appear in the output.

## Actors and automatic tags

The first token of the final log entry must tell readers who performed the action. A target identifier elsewhere in the message cannot stand in for the actor. Check the entry as stored, transmitted, or displayed, including any prefix the logger adds.

```text
{actor}> EVENT : {target}
```

- Default to `{name}>` for instance actions and `{GetType().Name}>` for component or service actions.
- For user requests, you may combine the user or session identifier with the handling system, as in `{memberId}:{GetType().Name}>`.
- For network connections, identify the connection and handling layer with a tag such as `{connectionName}>` or `{remoteEndpoint}:{GetType().Name}>`.
- A child object or domain layer may append its type to a tag received from its owner, as in `{ownerId}:{GetType().Name}>`.
- Use a reserved global tag even for application-wide lifecycle, environment, or network events that occur only once.
- `SEND>`, `RECV>`, `RECEIVED>`, and `HANDLED>` are limited shorthand forms that use the network operation as the actor. If logs from multiple connections or requests can interleave, put the actual actor first, as in `{connection}> SEND : {packet}`.
- If the actor is unclear or missing from existing entries, review which object, system, or request context owns the action before choosing a tag.
- When logging a caught exception directly, pass only the exception, as in `Debug.LogException(e)`, `logger.WriteExceptionLine(e.ToString())`, or `Console.WriteLine(e)`. Omit the explicit actor and any additional English text.

### Reserved global tags

- Use `SYSTEM>` for application startup and shutdown, boot events, the start and end of global initialization, and transitions between initialization stages.
- Use `ENV>` for the build, platform, runtime, hardware, language, time zone, resolution, launch arguments, and environment settings.
- Use `NETWORK>` for global network managers, listeners, and shared connection state that do not belong to a specific connection, socket, or client.
- Never abbreviate `NETWORK>` to `NET>`. The shorter form is easy to confuse with `.NET` and harder to find or recognize at a glance.
- When a specific component or connection owns the event, prefer its actual tag, such as `{component}>`, `{connection}>`, or `{remoteEndpoint}>`, over a reserved global tag.

```text
SYSTEM> APPLICATION START.
SYSTEM> INITIALIZE BEGIN.
ENV> BUILD : {version} ({configuration})
ENV> PLATFORM : {platform}
NETWORK> LISTEN : {endpoint}
{connectionName}> CONNECTED : {remoteEndpoint}
SYSTEM> INITIALIZE END.
```

Prefer assigning the tag once in a parent class, shared logger, middleware, base controller, or packet handler factory so every downstream log entry includes the actor automatically. With a tagged logger, pass only the event at the call site. Omit the redundant `{actor}>` prefix.

```csharp
public sealed class Logger
{
    public Logger(string tag)
    {
        Tag = tag;
    }

    public void WriteNotice(string message)
    {
        reporter.Write($"{Tag}> {message}");
    }

    private string Tag { get; }
}
```

In the ASP.NET request layer, have a base controller or middleware build the tag from the user or session and the controller. Log receipt, the start and end of processing, and the response centrally. Child controllers use the tagged logger without repeating the prefix.

```csharp
var tag = $"{memberId}:{GetType().Name}";
logger.Tag = tag;

logger.WriteNoticeLine("RECEIVED.");
logger.WriteNoticeLine("START HANDLE.");
logger.WriteNoticeLine($"END HANDLE : {elapsedMilliseconds} MS");
logger.WriteNoticeLine($"RESPONSE : {result} ({bytes.Length} BYTES)");
```

These calls produce the following entries.

```text
{memberId}:{controllerType}> RECEIVED.
{memberId}:{controllerType}> START HANDLE.
{memberId}:{controllerType}> END HANDLE : {elapsedMilliseconds} MS
{memberId}:{controllerType}> RESPONSE : {result} ({bytesLength} BYTES)
```

## 1. Required system logs

Emit these essential checkpoints on every normal run. They make it possible to compare execution environments, entry into and exit from major systems, initialization order, and state transitions across runs.

- Never suppress required entries with debug-only compilation or temporary flags.
- Equivalent normal runs must produce the same checkpoints in the same order.
- Keep wording and identifier positions stable for automated comparisons.
- Treat changes to the wording, removal of entries, and changes in order as changes to the contract with log consumers.
- Log matching start and completion events for each major system. If an operation can fail partway through, make it clear which event is missing.
- Record the environment details needed to reproduce a problem, such as the version, platform, build, resolution, and server environment.
- Keep frequently repeated low-level steps on the normal execution path out of the required logs.
- Have the parent or shared initialization layer attach component tags to initialization logs for major components so their relative order can be compared reliably.

```csharp
Debug.Log("SYSTEM> APPLICATION START.");
Debug.Log($"ENV> APPLICATION : {Application.version} ({Application.platform})");
Debug.Log($"{system.GetType().Name}> INITIALIZE BEGIN.");
Debug.Log($"{system.GetType().Name}> INITIALIZE END.");
Debug.Log($"{GetType().Name}> APP STEP : {previousStep} -> {currentStep}");
Debug.Log($"{GetType().Name}> WINDOW SIZE : {width} x {height}");
```

Would a missing or reordered entry indicate a change in normal execution? If so, keep it as a required system log.

## 2. Warnings

Log every deviation from the expected environment, values, or usage. Aim for zero warnings during normal execution and testing.

- Report unexpected conditions even if the system recovers or can continue.
- Warn about API misuse, missing configuration, out-of-range values, unexpected nulls, and unused requests.
- To avoid flooding the log on every frame or loop iteration, report a recurring cause once or when its state changes meaningfully.
- Resolve the underlying cause of a warning. Do not simply delete the log statement.
- The logging call already identifies the severity, so avoid routinely repeating `WARNING` in the fixed text.
- If execution cannot continue safely or the data is corrupt, report an error or raise an exception.
- Always include the actor so readers can identify the component, request, or user involved in the unexpected condition.

```csharp
Debug.LogWarning($"{name}> UI EFFECT NOT SET : {child.name}");
Debug.LogWarning($"{GetType().Name}> OUT OF INDEX : {index} / {values.Length}");
Debug.LogWarning($"{GetType().Name}> NO HANDLERS : {request.GetType().Name}");
Debug.LogWarning($"{name}> NOT INITIALIZED.");
```

Has execution deviated from expectations while remaining safe to continue? If so, log a warning and identify what needs fixing to return to zero warnings.

## 3. Debug logs

Use debug logs to inspect internal steps and values in an encapsulated system when a specific investigation requires them. They are especially useful for code affected by timing and external state, including networking, multithreading, operating system calls, and file system operations.

- Make it possible to disable or filter out debug logs during normal runs.
- Define the hypothesis and scope of the investigation first, then log only the steps needed to investigate it.
- Include an identifier that ties related events together, such as a thread, request, connection, or task ID.
- For concurrent work, distinguish start, wait, resume, completion, and cancellation events.
- Internal logs that users never see may use Korean for ease of reading.
- For English messages, follow the common rules for capitalization and identifiers.
- Remove temporary debug statements after the investigation. If they are worth reusing, put them in a dedicated debug channel with an explicit toggle.
- Even with abbreviated network verbs, prefix the message with a connection or request tag whenever concurrent connections or requests need to be distinguished.

```csharp
logger.LogDebug($"{connectionName}> SEND : {request.GetType().Name} ({requestId})");
logger.LogDebug($"{threadId}> 응답 대기를 시작함 : {requestId}");
logger.LogDebug($"{connectionName}> RECV : {response.GetType().Name} ({requestId})");
logger.LogDebug($"{threadId}> 작업 완료 : {elapsedMilliseconds}ms");
```

Do you need to inspect an internal step or actual value that the normal logging contract does not require? If so, use a debug log.

## 4. UX LOG

UX LOG is an optional channel for analyzing user behavior. Use it only when the project needs to relate what users saw, chose, and did next to their user and session context. Keep required diagnostic logs and warnings in their own channels.

- Record actions and outcomes that answer an analytical question. A button click alone may be insufficient.
- Define event names and property schemas in advance and keep them stable.
- Have the logger consistently attach shared context such as user, session, character, region, and client version.
- Preserve the identity of the user who acted in structured user or session fields as well as in the message text.
- Send values used for search or aggregation as structured properties even when they also appear in the message text.
- Keep UX LOG separate from the main execution path so logging failures cannot block gameplay.
- Record personal data, credentials, or raw free-form input only if there is a defined collection purpose and retention policy.
- For each new event, document the decision it informs, when it fires, and when duplicate events can occur.

```csharp
analyticsLogger.WriteLine(
    $"{user.Id}> USER LOGIN : {user.Nickname}",
    () => (nameof(AnalyticsEventGroup.User), new
    {
        UserId = user.Id,
        user.Nickname,
    }));
```

What decision about user behavior or UX outcomes will this record inform? If there is no answer, omit the event.

## Choosing a category

1. Must the entry appear during normal execution as a checkpoint for comparing event order? Use a required system log.
2. Can execution continue safely despite an unexpected state or incorrect usage? Log a warning.
3. Do you need temporary visibility into implementation steps or actual values? Use a debug log.
4. Will you aggregate user behavior over time to make a UX decision? Use UX LOG.

When an event serves multiple purposes, keep each channel's responsibilities separate. For example, completion of login system initialization is a required system log. An invalid configuration warrants a warning. Individual packet round trips belong in debug logs. The user's choice of login method belongs in UX LOG.

## Review checklist

- Did you choose the log category first?
- Do required logs always emit the same checkpoints in the same order during normal execution?
- Do warnings reveal every deviation from expectations, with zero warnings under normal conditions?
- Can debug logs be filtered out by default?
- Does each UX LOG event have an analytical purpose and structured properties?
- Is all fixed English text sent outside the system uppercase?
- Does each identifier use `{expression}`?
- Does the first token of each final entry identify the actor where required?
- Can a parent framework or shared logger guarantee that tags are added automatically?
- Do calls to tagged loggers omit the redundant actor prefix?
- Do global lifecycle, environment, and network logs use `SYSTEM>`, `ENV>`, and `NETWORK>` correctly?
- Do entries use a specific component or connection tag whenever one is available?
- Do caught exceptions pass `e` directly without an added actor or explanation?
- Are sensitive values excluded?
- Did you avoid unnecessary changes to third-party and generated code?
