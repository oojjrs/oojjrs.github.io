# C# Business Logic Guidelines

## Before You Start Coding

1. **Determine whether these rules apply.** After reading the common rules, consult this guide when writing C# business logic for a product. Check project memory for the user's decision on whether to enforce these rules strictly in this project. If there is no decision, ask first and record the answer.
2. **For projects under strict enforcement, find the applicable case before writing code.** For each change, check the declaration pattern, state owner, and call direction below. For UI work, include the prefab hierarchy and component placement in the same task. If no case fits or applicable rules conflict, stop writing code and tell the user where the guidance falls short. If the user declined strict enforcement, follow the project's conventions.
3. **Check naming in every case.** Use the semantic layer guide to choose terms and decide where each name belongs. Use the C# conventions for spelling and formatting, including `Ui`, `Id`, field names, and the `Interface` and `Enum` suffixes. Align names across prefabs, objects, scripts, and classes. Before creating a Hub member, also check the latest Hub keyword guide. [Semantic layer naming](https://oojjrs.github.io/codex/semantic-layer-naming-guideline.md) · [Unity C# coding conventions](https://oojjrs.github.io/codex/unity-csharp-coding-convention.md) · [Hub structure and classification](https://oojjrs.github.io/kr/unity/hub-architecture/)
4. **Compare projects when revising this guide.** Look for recurring responsibilities and call directions in maintained product code. If the architecture has changed, favor the most recent consistent usage. Exclude tests, temporary output, and reverted implementations from the evidence. Use the resulting guidelines when writing code.

## Writing Functions

1. **Define an extension method on the object it evaluates.**
   In Mines, `Answer.IsAllFlaggingExactly()` looks up the same cell again by answer ID to count flags on its neighbors. The caller, `Cell.Chord()`, already has that cell. Put the flag check on `Cell` and read only the answer number from `Answer`.

2. **When processing multiple entities, let each entity handle its own changes.**
   In Mines, `Game` decides which cells to process at the end of a match. The server's `CellExtensions` should change one cell's visibility, increment its version if the state changed, and call `Ship()` on that change. In Rebellion, `GameFunction.Win()` handles the win and delegates each user's record update to `Ship.User.SetGameWin()`.

3. **Pass an argument only as far as the function that uses it.**
   In Mines, the server Handler needs `User` to check permission to open a cell. After that, `Cell.Open()` only forwards `user`, and even the last function in the chain leaves it unused. Keep the permission check in the Handler and call `cell.Open()` once it passes.

4. **Validate each action at the trust boundary before the first state change.**
   Enforce the same preconditions on every input path for the same action. The system function that receives UI input checks the arguments, permissions and current state. A server Handler validates client requests independently. If any check fails, reject the action before calling the internal function. Internal functions rely on the conditions their callers guarantee and must not check them again.

   In Mines, the room's start button and keyboard shortcut both call `StartInroomGame()`. Check host status, the waiting phase and readiness there before changing match settings.

   In Rebellion, `GameAbandon.Process()` checks that the game exists, the user is in it and the game is still active. `GameFunction.Abandon()` records the loss without repeating those checks.

5. **Displaying the same game state again must leave gameplay records intact.**
   Creating a treasure cell's model twice or rendering it late must yield the same discovery streak and achievement results. The display function may play effects. Depending on the game's architecture, count discoveries on the server or when the client receives the result.

6. **Read a displayed record from the data that owns it.**
   The Mines scoreboard maps a match participant's `User` to the current room's `Player`, then looks up the `User` again to read the win count. If the opponent leaves the room, this can display zero wins even though the match record still exists. Read wins directly from the original match `User`.

7. **Validate a replacement request before clearing existing state.**
   Mines clears the current match and answers as soon as a new match request arrives, then checks the participant count and stage data. Perform these checks first in the match creation Handler so a rejected request leaves the active match intact.

8. **Distinguish an asynchronous save in progress from a completed save.**
   In Mines, `GameMonitor` marks a match ID as processed before the save starts. If the save fails, it skips later deliveries of the same result. Suppress duplicate calls while saving and mark the match complete only after a successful save. On failure, retry the save without repeating the win announcement.

## Rules by Case

1. **Entity · `Data`, `Record`, `Manager`**
   Choose one of three forms before writing code. **Record only** uses `X`, `XRecord`, and `XManager` with `Record.Id` as the identifier. **Data and Record** links definitions to state through `XData.Key` and `XRecord.DataKey`, with `XManager` combining the two. **Data only** uses `XData` and connects the `Stub` needed by actual client consumers. When `Data` exists, decide first whether it needs `ReferenceIndex`. Follow the existing entity workflow for `DataBuilder` registration, Manager ownership and cleanup, and any required persistence and transmission in either direction. [Entity workflow](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/master/codex/skills/oojjrs-unity-csharp-entity-workflow/SKILL.md)

2. **UI · Screen code and prefabs**
   Keep UI fields, ordinary properties, and ordinary methods `private`. Implement `oui` callbacks explicitly and use `protected override` for `Page` and `Updater` lifecycle methods. **Input follows `UI → a single call to the responsible system function`.** **Display updates follow `system state change → Listener → Updater.OnUpdate → control`.** Only top-level UI roots designated by the project may be opened directly from outside to establish the initial subscription. Put the screen script, `RectTransform`, `CanvasGroup`, and `GamepadSupporter` on the `Page` screen root. Attach each button, input, or text script to the GameObject of the control it handles.

3. **UI List · Standard structure for dynamic lists**
   The **list** is `XList : Updater, MyList.Master<XListEntry, T>` with `[RequireComponent(typeof(MyList))]`. Declare `[SerializeField] private XListEntry _prefab` and implement `Master.Data` and `Master.Prefab` explicitly. Call `GetComponent<MyList>().UpdateEntries(this, values)` in `OnUpdate()`.
   The **row root** is `XListEntry : Updater, MyListEntry<T>` with explicit implementations of `Value` and `SortingOrder`. `MyList` supplies the row value. In the **prefab**, attach `XList` to the same object as `MyList` and assign the row root's `XListEntry` to `_prefab`. Put a `FinderFromListEntry` for the value type on the row root. Put `FinderInParent` alongside display or input components on each child that uses the value. Reflect ownership in names, as in `LobbyRoomList → LobbyRoomListEntry → LobbyRoomListEntryTitleText`. For fixed-position scoreboards, place slots directly in the prefab.
4. **Enhancer · `Updater` and `UpdaterListener`**
   Set `Listener.X = true` in the screen's `OnEnabled()` and set it to `false` in `OnDisabled()`. The Listener's `bool` setter handles `+=` and `-=` with the same callback. Derive a Hub subscription name from **owner path + event name**, removing `Hub`, `On`, and repeated words. `Hub.App.Display.OnResolutionChanged` becomes `AppDisplayResolutionChanged`, and `Hub.App.Settings.OnSettingsChanged` becomes `AppSettingsChanged`. The entity subscription for `Notifier.Cell.OnUpserted` is `Cell`.
   **To display only specific entity changes**, the subscriber sets `XCondition` and clears it to `default` when unsubscribing. The Listener uses `Flag |= XCondition(values)` when a condition exists and `Flag = true` otherwise. This preserves a pending refresh if an unrelated event arrives before the next screen update.
5. **Control · Combining existing controls**
   Start with an existing `Primitive` for the base appearance. Configure screen-specific differences on the instance and use a Variant for shared styles. Put shared layout and interaction in `Control/Layout`, game components shared by several screens in `Control/Parts`, and screen-specific behavior in the corresponding `Ui`. Place each interaction script on the same object as the component it controls. Invoke game functions through `oui control → explicit callback → responsible Hub function`.

6. **Core · `oh` callback Receiver**
   Apply this pattern when an `oh` component looks for its callback on the same GameObject. Append `Receiver` to the sending component's name and declare `[RequireComponent]`. Place both components together in the prefab and explicitly implement the library interface. Calls follow `oh → XReceiver → responsible Hub function`.

7. **Hub · State ownership and nested names**
   Identify who executes the operation, how long the state lives, and who owns the responsibility. Choose an existing keyword from the latest Hub guide. Match file names to the nested `static` type path, as in `Hub.App.Display.cs`. Use `partial` for types spanning multiple files. Even inside Hub, use the full path, such as `Hub.App.Settings`, to call another Hub subsystem. Route state changes through a function on the owning Hub, which updates the value and publishes the event. [Hub structure and classification](https://oojjrs.github.io/kr/unity/hub-architecture/)

8. **Extensions · Environment-specific behavior for shared entities**
   The server and client share entity types. Put functions that need one side's Manager, Hub, or Unity resources in that side's `EntityPlus/XExtensions` as `public static` extension methods. Both sides can use the name `region.GetCells()`. The client implementation queries `Hub.Ingame.Manager.Cell` and the server implementation queries `Hub.Manager.Cell`.

9. **Command · Converting client actions to requests**
   Define a `static` class `XCommand` for each target in `Client/Command`. Name methods after actions, such as `Open` or `Create`. Use overloads when only the actor differs. Calls follow `client system → XCommand.Action → Hub.Net.SendRequest()`. The Command extracts request fields such as ID and DataKey from its arguments. The calling system decides whether to act and handles setup and cleanup. `Hub.Net.SendRequest()` handles requester ID, replay recording, and transmission.

10. **Request packet · Sending the target and action to the server**
    In shared `Net/Requests`, define `Target+Action+Request` as a subclass of `Request`. Declare only the fields needed for server processing on `CellOpenRequest`. The shared `Request` owns the requester ID. The Command creates the request and the server's `Hub.Handler.CallBy()` dispatches it to the Handler for its type. When request types or transmitted fields change, update `ReplayDefinition` with the existing generator.

11. **Db · ODB storage tables**
    Declare `XRow` as a `record` in `Db`. Use `DataKey` as the key for rows tied to definitions and the record's identifier for individual match records. In `GameDbContext`, add the `OdbSet<XRow, TKey>` query property and the `AddEntity` registration in `OnModelCreating()` together. Use `nameof` for the table name. `Hub.Db` handles file selection, loading, and saving. When a failed save requires removing a newly added row, handle that in the save function.

12. **EntityPlus Model · Connecting entities to Unity models**
    Place `XModel : Updater` and `XFinder` on the same object in the prefab. Declare `[RequireComponent(typeof(XFinder))]` on the model. `XModelSpawner` receives updates through `Listener.X` and obtains the prefab from the Stub for an entity that has no model. **Instantiate the model → assign the entity to the Finder → register the model in `Hub.Ingame.Model.X` by `Record.Id`.** The model reads the Finder in `OnStart()`. Clear model registrations during match cleanup.

13. **`oh` and `oui` · Existing library APIs**
    Use the wrapper API in project code whenever a wrapper exists for a Unity component. Use `MyButton` for buttons and `MyText` for text. Pass values that must display literally, such as nicknames, to `EscapedText`. Follow the existing `SetActiveSafety()` and `DestroyObjectSafety()` contracts for activation and removal. Guarantee required references through declarations, initialization, and prefab placement.

14. **Stub · Client access to shared `XData`**
    `Client/EntityPlus/XStub` stores the `XData` received by its constructor in `Data { get; }` and exposes images, prefabs, and localized strings through properties. `DataBuilder` creates the Stub and registers it by `Data.Key`. The client looks it up through `Hub.Data.Stub.X`. For types with a defined empty value, use `Hub.Data.Stub.Empty.X`. **Look up Stubs by `Key` and resources by `ReferenceIndex`.**

15. **Server Handler · Request validation and exception handling**
    Calls follow `Hub.Net.HandleRequest() → Hub.Handler.CallBy() → Hub.Handler.Target.Action → domain function`. The Handler checks the required target, membership, permissions, and current state before making changes. Convey the specific reason for rejection with a `ReplyCodeException` carrying a code such as `CellNotFound` or `UserNotPermitted`.
    **The shared receiver converts exceptions into responses.** Catch `ReplyCodeException` first and call `FlushError(e.Value)`. For unexpected exceptions, respond with `FlushError(ReplyCode._Exception)` and pass the original exception to `Debug.LogException(e)`. `FlushError()` clears the response buffer. The code that changed an entity is responsible for any rollback of changes already made. [Logging guidelines](https://oojjrs.github.io/codex/logging-guideline.md)

16. **Response packet · Applying changes and notifying subscribers**
    The server collects updated entities in `ResponseBuilder.Upserts.X` and deleted IDs in `Deletions.XIds`. It builds the response arrays in `Flush()`. For a successful response, the client applies deletions first, calls `Upsert()` on the Manager for each Record, and collects the returned entities in `Notifier.X`. **Call `Notifier.Notify()` in `OnFinishThisHandling()` at the end of the incoming batch.**

17. **Oplat · Service calls through `Config` and `Result` (provisional)**
    The `Hub.Net.X` that owns the service creates a Config named for the action, such as `SendConfig`. The Config explicitly implements the interface to supply arguments and a cancellation token. Calls follow `Hub.Net.X → Oplat service → Result callback`. Handle each outcome in `OnOk`, `OnBusy`, `OnFailed`, or `OnException`. Create a separate Result for each call when it needs per-call state. Revisit this pattern after the user has implemented it firsthand.

18. **Scene transitions · Before and after loading**
    `Hub.App.Scene.GoToX()` creates `Core/XSceneTransition`. Declare `[RequireComponent(typeof(SceneTransition))]` on the transition component and implement `SceneTransition.RequestInterface` explicitly. In `OnLoadBeginAsync()`, set the Loading phase, clean up the previous scene, and prepare resources for the target scene. On failure, release acquired references and follow the recovery path. Once `oh` finishes loading, open the target screen in `OnLoadEndAsync()`, set the final phase, and remove the transition object.

19. **Setter · Registering scene and prefab references with Hub**
    **By default, register references in `private Awake()` for new Setters.** For references on the same object, use `[RequireComponent]` and `GetComponent<T>()` and assign them to the owning Hub member. To register multiple direct children, put the Setter on the parent and match each child's name to the result of `nameof` on its target member. After registration, remove only the Setter component with `this.DestroySafety()`.

20. **Input Actions Receiver · Connecting action maps to game input**
    `Core/XReceiver : Updater` explicitly implements the generated action map interface. Create the instance in `OnAwake()` and connect it with `SetCallbacks(this)`. Use `Listener` and `OnUpdate()` to enable or disable the map according to input eligibility. Disable the map and subscriptions in `OnDisabled()`. In `OnDestroyed()`, detach callbacks and call `Dispose()`. At the appropriate input phase, route UI shortcuts to `Hub.Ui.Handle` and gameplay input to the responsible `Hub.Ingame` function.

21. **ReferenceTable · Looking up client resources by index**
    Declare resource fields in `[Serializable] struct XReference` under `Client/EntityPlus`. Define the asset type with an empty `XReferenceTable : TableT<XReference>`. Connect it to `AssetStartup` or `AssetIngame` according to when the resources are needed. Calls follow `XStub → Hub.Asset → XReferenceTable.Get(Data.ReferenceIndex)`. When reordering the array, update each `ReferenceIndex` that points to an affected entry.

22. **Finder · Who supplies `Value` and who reads it**
    **Models.** The code that calls `Instantiate()` assigns the entity to `XFinder.Value` on the new object. Leave the body of `XFinder : FinderT<X>` empty. The model on the same object reads the value. **UI lists.** `MyList` assigns the value to the row's `MyListEntry<X>.Value`. The row root's `XFinderFromListEntry` supplies it, and child UI reads it through `XFinderInParent.Value` on its own object. **Hub-owned values.** `XFinderFromHub` reads the corresponding Hub value in its `Value` getter.
23. **Monitor · Responding to state changes or running each frame**
    In `XMonitor`, `X` names the target being monitored or driven. To react to state changes, subscribe only to the necessary Listener events in `Updater` and compare the current state with any required previous values in `OnUpdate()`. For per-frame work, check the execution conditions in `private Update()` and call the responsible Hub function. Put Monitors for targets that span scenes, such as sessions, on the `Core` prefab. Put Monitors that update in-game objects in the corresponding scene.

24. **MyReel · Chat lists with variable row heights**
    Use the `ScrollRect → Viewport → Content` hierarchy from `MyReel.Vertical`. Attach `MyReel` and `XReel` to `Content` and assign the row prefab to `_prefab`. In `XReel : Updater, MyReel.Master<XReelEntry, T>`, call `UpdateEntries(this, values)` from `OnUpdate()`. The row root implements `EntryInterface<T>`. The child that determines the row's height fills in its content in `SizeResolverInterface.ResolveSize()`. **Supply the row value → resolve the child's content and size → position the row.** Use `FollowBottom` so chat follows new messages only when the user was already at the bottom.

25. **Server Ruleset · Match decisions by mode (Mines)**
    `Server/Hub.Ingame.Ruleset` owns the `private RulesetInterface` and its current implementation. Put each `private sealed` implementation in a mode-specific file and pass `Game` to its constructor. Select the implementation by `game.Record.Mode` when creating the match and clear it during cleanup. Handlers and the server's Ingame system request decisions through functions such as `Ruleset.CanAct` and `ShouldSwitchTurn`. The Handler handles action rejections, and Ingame performs the actual turn switch. Use `RulesetNotSupported` for an unsupported mode and `RulesetNotFound` for a lookup before creation.

26. **Client Behavior · Input and presentation by mode (Mines)**
    `Client/Hub.Ingame.Behavior` owns the `private BehaviorInterface` and its current implementation. Put each `private sealed` implementation in a mode-specific file, select it after game preparation, and reset it to `NoneBehavior` during match cleanup. Calls follow `CellExtensions → Hub.Ingame.Behavior → mode-specific implementation → CellCommand`. Each mode interprets the same cell activation as `Open` or `Pick` and determines how to present the cell action.

27. **AI Brain · Decisions by difficulty and action requests (Mines)**
    `Hub.Ingame.Ai` selects a Brain by difficulty. Each Brain explicitly implements `BrainInterface.Run()` and `Clear()`. The host requests the current turn's AI action through `AiMonitor → Hub.Ingame.Ai.Run() → Brain → CellCommand.Pick(cell, user)`. Use a cell snapshot for background computation and discard the result if the match, turn, or cell state changes. After sending a request, suppress duplicates until the state changes. Clear both calculation and waiting state in `Clear()`.

28. **Replay · Collecting packets and saving each match (Mines)**
    `Hub.Net` records each request after filling in the requester ID and before transmission. Serialize the response before applying state changes, then pass it to `Hub.Replay.Receive()` afterward so even the last response belongs to the match. Once a new match ID is known, prepend the create, restart, or continue request to that match's record. `ReplayCodec` handles encoding and `ReplayArchive` handles the file format. Dequeue a record after a successful local save and run cloud operations in order. Merge by account and `TableId`. Await `FlushAsync()` at shutdown.

29. **Server-only source data · `XSecret` and `XKeeper` (Mines)**
    Name types internal to `Server` by their actual roles. Use `XSecret` for **original data that the server must keep private from the client**, `XKeeper` for the type that stores and retrieves it, and `Server.Hub.Keeper.X` as the access path. Mines stores an `Answer` containing `AnswerSecret` in `AnswerKeeper` by cell ID. Register and remove answers as cells are created and deleted. Clear the Keeper during match and session cleanup.
    **Keep the original data on the server. When the game rules allow disclosure, copy only the values to reveal into the shared `Record` and send it.** For example, fill in `CellRecord.Number` and call `Ship()` when revealing a cell. [Keeper definition in Hub](https://oojjrs.github.io/kr/unity/hub-architecture/)

30. **Client Room and Player · Construction and lookup (Mines)**
    Give both `Room` and `Player` under `Client/EntityPlus` a constructor that accepts local values and another that accepts a platform interface. UI and Finder use the same query properties in both cases. Internally, those properties read local values or `MyRoom` and `MyPlayer`. This rule covers only construction and lookup for these two types.

31. **Session · Host decisions and client execution (Mines)**
    `Hub.Session.Host` checks host status and the current phase, then updates `Hub.Net.Room` with the next phase and its scheduled time. Set the start time once all human participants have reported loading complete for the current session ID. Exclude AI players and spectators from this count. On room state updates and in `IntervalTick()`, `Hub.Session` uses platform UTC time to determine when to act. Each client's `Hub.Session.My` uses the session ID to prevent duplicate loads and starts. Report load completion through `IngameSceneTransition → Hub.Session.My.ReportLoaded() → Hub.Net.Player.StartUpdateLoadedSessionId()`.
