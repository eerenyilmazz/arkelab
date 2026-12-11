import { StatusBar } from "expo-status-bar";
import * as SecureStore from "expo-secure-store";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Image, KeyboardAvoidingView, Modal, Platform, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { AGENTS, agentName, pair, parsePairing, request } from "./protocol";
import { C, MONO } from "./theme";
import { DesktopScreen, NetworkGate, ScreenMark, needsNetwork, send, useNetwork } from "./remote";
import * as ScreenOrientation from "expo-screen-orientation";
import * as Notifications from "expo-notifications";
import { CONNECTION_KEY, announce, startReplyNotifications } from "./replies";
import { JiraProject } from "./jira-project";
import { GithubAccount } from "./github-account";
import { pickPhoto } from "./modules/arkelab-replies";
import { PROJECT_COLORS, PROJECT_FORMS, ProjectIcon, projectAppearance, useProjectIconMotion } from "./project-icon";

const KEY = CONNECTION_KEY;
// Each agent CLI in its brand colour with its own mark.
// Each agent's own colour and mark; tint is the colour its name is written in on the dark background.
const AGENT_LOOK = { claude: { color: "#d97757", tint: "#e8987a", mark: "✻" }, codex: { color: "#f4f4f2", ink: "#111", tint: "#e9e9e4", mark: "❁" }, gemini: { color: "#4f7cf0", tint: "#86a6f6", mark: "✦" }, opencode: { color: "#2b2b28", tint: "#c8c8bf", mark: "▣", border: true } };
const toolOf = (session) => (session.provider === "shell" ? session.cli : session.provider);
const DAYS = ["Pazar", "Pazartesi", "Tuesday", "Wednesday", "Thursday", "Cuma", "Cumartesi"];

const clock = (date) => String(date.getHours()).padStart(2, "0") + ":" + String(date.getMinutes()).padStart(2, "0");
function when(value) {
  if (!value) return "";
  const date = new Date(value), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(value).setHours(0, 0, 0, 0)) / 86400000);
  return days <= 0 ? clock(date) : days === 1 ? "Yesterday" : days < 7 ? DAYS[date.getDay()] : date.getDate() + "." + (date.getMonth() + 1);
}
const dayTitle = (value) => { const label = when(value); return label.includes(":") ? "Today " + label : label + " " + clock(new Date(value)); };

function Button({ children, onPress, tone = "quiet", disabled = false }) {
  return <Pressable disabled={disabled} onPress={onPress} style={[styles.button, tone === "primary" && styles.primary, tone === "danger" && styles.danger, disabled && styles.disabled]}><Text style={[styles.buttonText, tone === "primary" && styles.primaryText]}>{children}</Text></Pressable>;
}
const Round = ({ children, onPress }) => <Pressable onPress={onPress} hitSlop={8} style={styles.round}><Text style={styles.roundText}>{children}</Text></Pressable>;

function ProjectAppearance({ project, current, save, close }) {
  const [draft, setDraft] = useState(() => projectAppearance(project.projectId, current));
  const motion = useProjectIconMotion();
  return <Modal visible transparent animationType="fade" onRequestClose={close}>
    <Pressable accessibilityLabel="Close" style={styles.modalBackdrop} onPress={close}/>
    <View style={styles.appearanceSheet} accessibilityViewIsModal>
      <Text style={styles.appearanceTitle}>Project icon</Text>
      <View style={styles.appearanceHeading}>
        <ProjectIcon id={project.projectId} appearance={draft} size={92} motion={motion}/>
        <Text style={styles.rowPreview} numberOfLines={1}>{project.name}</Text>
      </View>
      <Text style={styles.section}>Shape</Text>
      <View style={styles.swatches}>{PROJECT_FORMS.map(({ id, label }) => <Pressable key={id} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: draft.icon === id }} style={[styles.swatch, draft.icon === id && styles.selectedSwatch]} onPress={() => setDraft({ ...draft, icon: id })}>
        <ProjectIcon id={project.projectId} size={36} appearance={{ ...draft, icon: id }}/>
      </Pressable>)}</View>
      <Text style={styles.section}>Color</Text>
      <View style={styles.swatches}>{PROJECT_COLORS.map(([color, label]) => <Pressable key={color} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: draft.color === color }} style={[styles.swatch, draft.color === color && styles.selectedSwatch]} onPress={() => setDraft({ ...draft, color })}>
        <View style={[styles.colorDisc, { backgroundColor: color }]}/>
      </Pressable>)}</View>
      <View style={styles.appearanceActions}><Button onPress={() => save(null)}>Default</Button><Button tone="primary" onPress={() => save(draft)}>Save</Button></View>
    </View>
  </Modal>;
}

// Agent replies are Markdown; bold, inline code, code blocks and bullets are enough on a phone.
function Rich({ text, style }) {
  return String(text).split(/```[a-z]*\n?/).map((block, index) => index % 2 ? <Text key={index} selectable style={styles.codeBlock}>{block.replace(/\n$/, "")}</Text> : <Text key={index} selectable style={style}>{block.split("\n").map((line, row) => {
    const bullet = /^\s*[-*]\s+/.test(line);
    const parts = (bullet ? line.replace(/^\s*[-*]\s+/, "") : line.replace(/^#+\s+/, "")).split(/(\*\*[^*]+\*\*|`[^`]+`)/);
    return <Text key={row}>{row ? "\n" : ""}{bullet ? "•  " : ""}{parts.map((part, at) => part.length > 4 && part.startsWith("**") && part.endsWith("**") ? <Text key={at} style={styles.bold}>{part.slice(2, -2)}</Text> : part.length > 2 && part.startsWith("`") && part.endsWith("`") ? <Text key={at} style={styles.inlineCode}>{part.slice(1, -1)}</Text> : part)}</Text>;
  })}</Text>);
}

// The main lens of Pro iPhones cannot focus closer than about 20 cm; the virtual multi-camera switches to the
// ultra-wide (macro) lens up close, as the Camera app does. Names are the system's own, in its language.
const closeLens = (lenses = []) => lenses.find((name) => /triple/i.test(name)) || lenses.find((name) => /dual wide/i.test(name));

function Pairing({ onConnected, network }) {
  const [raw, setRaw] = useState(""), [busy, setBusy] = useState(false), [scanning, setScanning] = useState(false), [torch, setTorch] = useState(false), [paste, setPaste] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  // Focus stays continuous (autofocus "on" would focus once and lock); lens is the multi-camera when the phone has one.
  const [lens, setLens] = useState(undefined);
  const scanned = useRef(false);
  const connect = async (value = raw) => {
    setBusy(true);
    try {
      const pairing = parsePairing(value);
      // The code carries this phone's network node, signed in by the desktop: no login on the phone.
      // Through Funnel (HTTPS) the phone needs no network of its own; inside the tailnet it joins first.
      if (needsNetwork(pairing.endpoint)) await network.join(pairing);
      else await network.forget();
      const connection = { ...(await pair(pairing, send)), netName: pairing.netName };
      await SecureStore.setItemAsync(KEY, JSON.stringify(connection));
      onConnected(connection);
    } catch (error) { Alert.alert("Could not connect", error.message); }
    finally { setBusy(false); }
  };
  const openScanner = async () => {
    if (!permission?.granted && !(await requestPermission()).granted) return Alert.alert("Camera permission required", "Allow camera access to scan the pairing QR code.");
    scanned.current = false;
    setScanning(true);
  };
  // A scanned code connects right away; the scanner fires repeatedly, so only the first read counts.
  const onScan = ({ data }) => {
    if (scanned.current) return;
    scanned.current = true;
    setScanning(false);
    setRaw(data);
    connect(data);
  };
  if (scanning) return <View style={styles.scanner}><CameraView style={StyleSheet.absoluteFill} selectedLens={lens} onAvailableLensesChanged={({ lenses }) => setLens(closeLens(lenses))} enableTorch={torch} barcodeScannerSettings={{ barcodeTypes: ["qr"] }} onBarcodeScanned={onScan}/>
    <View style={styles.scanShade}><Text style={styles.scanTitle}>Fit the QR code in the frame</Text><Text style={styles.scanHint}>ArkeLab → Connections → Mobile</Text></View>
    <View style={styles.scanRow}><View style={styles.scanShadeSide}/><View style={styles.scanFrame}>{["tl", "tr", "bl", "br"].map((corner) => <View key={corner} style={[styles.corner, styles[corner]]}/>)}</View><View style={styles.scanShadeSide}/></View>
    <View style={[styles.scanShade, styles.scanBottom]}><Button onPress={() => setTorch(!torch)}>{torch ? "Turn off light" : "Light"}</Button><Button onPress={() => setScanning(false)}>Cancel</Button></View>
  </View>;
  return <ScrollView contentContainerStyle={styles.pairing} keyboardShouldPersistTaps="handled">
    <Image source={require("./assets/icon.png")} style={styles.appIcon}/>
    <Text style={styles.brand}>ARKE LAB</Text>
    <Text style={styles.title}>Your agents{"\n"}cebinde.</Text>
    <Text style={styles.subtitle}>Connect to ArkeLab on your computer; write to the agents in your projects and follow what they do.</Text>
    <View style={styles.stepsCard}>{["On the computer, turn on the connection in ArkeLab → Connections → Mobile.", "Press Add phone, approve on the Tailscale page that opens on the computer.", "Scan the QR code that appears here. The phone needs no sign-in or Tailscale."].map((text, index) => <View key={index} style={styles.stepRow}><Text style={styles.stepNo}>{index + 1}</Text><Text style={styles.stepRowText}>{text}</Text></View>)}</View>
    <Button tone="primary" disabled={busy} onPress={openScanner}>{busy ? "Connecting…" : "Scan the QR code"}</Button>
    {paste ? <><TextInput value={raw} onChangeText={setRaw} style={styles.pairInput} multiline autoCapitalize="none" autoCorrect={false} placeholder="Pairing data" placeholderTextColor={C.muted}/><Button disabled={busy || !raw.trim()} onPress={() => connect()}>Connect</Button></> : <Pressable onPress={() => setPaste(true)}><Text style={styles.pasteLink}>No camera? Paste the pairing data</Text></Pressable>}
  </ScrollView>;
}

// The CLI's mark, for rows that are an agent rather than a project.
// The agents running in a project, side by side in their own colours; a plain shell shows as >_.
function AgentChips({ live }) {
  const shown = live.slice(0, 4), more = live.length - shown.length;
  return <View style={styles.chips}>{shown.map((session, index) => <View key={session.id} style={[styles.chip, index > 0 && styles.chipNext]}>{toolOf(session) ? <AgentMark tool={toolOf(session)} size={22}/> : <TerminalMark size={22}/>}</View>)}{more > 0 && <Text style={styles.chipMore}>+{more}</Text>}</View>;
}

function AgentMark({ tool, size = 40 }) {
  const look = AGENT_LOOK[tool] || { color: C.raised, mark: "◇" };
  const brand = tool === "codex" || tool === "claude";
  return <View style={[styles.mark, { width: size, height: size, borderRadius: size * 0.29, backgroundColor: brand ? (tool === "codex" ? "#2b344e" : "#493126") : look.color }, look.border && styles.markBorder]}>
    {tool === "claude" ? Array.from({ length: 6 }, (_, i) => <View key={i} style={{ position: "absolute", width: size * 0.58, height: Math.max(1, size * 0.05), borderRadius: 2, backgroundColor: "#ef9f7e", transform: [{ rotate: `${i * 30}deg` }, { scaleX: i % 2 ? 0.85 : 1 }] }}/>) :
      <Text style={[styles.markText, { color: tool === "codex" ? "#dce5ff" : look.ink || "#fff", fontSize: size * (tool === "codex" ? 0.42 : 0.5), lineHeight: size * 0.65 }]}>{tool === "codex" ? "›_" : look.mark}</Text>}
  </View>;
}
const TerminalMark = ({ size = 40 }) => <View style={[styles.mark, { width: size, height: size, borderRadius: size / 3, backgroundColor: C.raised }]}><Text style={[styles.termMark, size < 30 && { fontSize: size * 0.42 }]}>{">_"}</Text></View>;
const Section = ({ title }) => <Text style={styles.section}>{title}</Text>;

// What a new message starts with: the agent picked with +, or the one this project used last.
const isSlash = text => /^\/(?:[a-z][\w:.-]{0,63}(?:[ \t][^\r\n]*)?)?$/i.test(text);
const CLI_COMMANDS = {
  codex: ["/", "/model", "/status", "/plan", "/review", "/compact", "/diff", "/resume", "/skills", "/mcp"],
  claude: ["/", "/help", "/model", "/status", "/context", "/compact", "/diff", "/resume", "/plan", "/mcp", "/skills", "/permissions"],
};
function Composer({ placeholder, busy, onSend, agent, tool = agent, onPickAgent, allowImage = true }) {
  const [draft, setDraft] = useState(""), [image, setImage] = useState(null), [picking, setPicking] = useState(false);
  const input = useRef(null);
  const commands = /^\/[\w-]*$/.test(draft) ? (CLI_COMMANDS[tool] || []).filter(command => command.startsWith(draft)) : [];
  const attach = async () => {
    setPicking(true);
    try { const picked = await pickPhoto(); if (picked) setImage(picked); }
    catch (error) { Alert.alert("Could not add image", error.message); }
    finally { setPicking(false); }
  };
  const send = async () => {
    const text = draft.trim();
    if ((text || image) && await onSend(text, image)) { setDraft(""); setImage(null); }
  };
  return <View style={styles.composerWrap}>
    {!!commands.length && <ScrollView horizontal keyboardShouldPersistTaps="always" contentContainerStyle={styles.commandRow}>{commands.map(command =>
      <Pressable key={command} style={styles.command} onPress={() => { setDraft(command === "/" ? command : command + " "); input.current?.focus(); }}><Text style={styles.commandText}>{command}</Text></Pressable>)}</ScrollView>}
    {image && <View style={styles.attachment}><Image source={{ uri: "data:image/jpeg;base64," + image }} style={styles.attachmentPreview}/><Text style={styles.rowPreview}>Image added</Text><Pressable onPress={() => setImage(null)} hitSlop={8} accessibilityLabel="Remove image"><Text style={styles.closeX}>×</Text></Pressable></View>}
    <View style={styles.composer}>
      {onPickAgent && <Pressable accessibilityLabel="Choose agent" onPress={onPickAgent} style={styles.round}>{agent ? <AgentMark tool={agent} size={30}/> : <Text style={styles.roundText}>+</Text>}</Pressable>}
      <View style={styles.inputPill}>
        {allowImage && <Pressable accessibilityLabel="Add image" disabled={busy || picking} onPress={attach} style={styles.composerTool}><Text style={styles.composerGlyph}>▧</Text></Pressable>}
        {tool && <Pressable accessibilityLabel="Write a CLI command" onPress={() => { setDraft(value => value.startsWith("/") ? value : "/"); input.current?.focus(); }} style={styles.composerTool}><Text style={styles.composerGlyph}>/</Text></Pressable>}
        <TextInput ref={input} value={draft} onChangeText={setDraft} autoCapitalize={draft.startsWith("/") ? "none" : "sentences"} autoCorrect={!draft.startsWith("/")} style={styles.input} multiline maxLength={32000} placeholder={placeholder} placeholderTextColor={C.muted}/>
        {!!(draft.trim() || image) && <Pressable accessibilityLabel="Send" disabled={busy} onPress={send} style={styles.send}><Text style={styles.sendText}>{busy ? "…" : "↑"}</Text></Pressable>}
      </View>
    </View>
  </View>;
}
const pickAgent = (set) => Alert.alert("Which agent?", null, [...AGENTS.map((item) => ({ text: agentName(item), onPress: () => set(item) })), { text: "Cancel", style: "cancel" }]);

// A project: its working agents, plain terminals and earlier conversations; the box below starts a new task.
function Project({ call, projectId, name, open, onBack }) {
  const [info, setInfo] = useState(null), [problem, setProblem] = useState(null), [agent, setAgent] = useState(null), [busy, setBusy] = useState(false), [history, setHistory] = useState(false);
  const load = async () => { try { setInfo(await call("project.read", { projectId })); setProblem(null); } catch (error) { setProblem(error); } };
  useEffect(() => { load(); const timer = setInterval(load, 3000); return () => clearInterval(timer); }, [projectId]);
  const tool = agent || info?.agents?.at(-1)?.tool || info?.conversations?.[0]?.tool || "claude";
  const start = async (text, image) => {
    setBusy(true);
    try {
      const started = await call("chat.send", { projectId, text, provider: tool, ...(image && { image }) });
      setAgent(null);
      if (isSlash(text)) open({ name: "terminal", id: started.sessionId, title: name, tool });
      else open({ name: "chat", projectId, title: name, target: { sessionId: started.sessionId }, pending: text || "Image added" });
      return true;
    } catch (error) { Alert.alert("Could not start", error.message); return false; }
    finally { setBusy(false); }
  };
  const terminal = async () => { try { const started = await call("agent.start", { projectId, provider: "shell" }); open({ name: "terminal", id: started.id, title: name }); } catch (error) { Alert.alert("Could not open terminal", error.message); } };
  const close = (row, label) => Alert.alert(label + " close?", name, [{ text: "Cancel", style: "cancel" }, { text: "Close", style: "destructive", onPress: async () => { try { await call("agent.stop", { id: row.id }); load(); } catch (error) { Alert.alert("Could not close", error.message); } } }]);
  const remove = () => Alert.alert("Remove project", "The folder and tasks are kept. The project is removed from the ArkeLab list.", [
    { text: "Cancel", style: "cancel" },
    { text: "Remove", style: "destructive", onPress: async () => {
      setBusy(true);
      try { await call("project.remove", { projectId }); onBack(); }
      catch (error) { Alert.alert("Could not remove project", error.message); }
      finally { setBusy(false); }
    } },
  ]);
  const agents = info?.agents || [], terminals = info?.terminals || [], conversations = info?.conversations || [];
  return <SafeAreaView style={styles.safe}><StatusBar style="light"/><KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === "ios" ? "padding" : undefined}>
    <View style={styles.projectTop}><Round onPress={onBack}>‹</Round>
      <View style={styles.projectTitle}><Text style={styles.projectName} numberOfLines={1}>{name}</Text><Text style={styles.chatStatus}>{info ? `${agents.length} agent · ${terminals.length} terminal` : ""}</Text></View>
      {info?.jiraConnected && <Pressable accessibilityLabel="Open Jira board" onPress={() => open({ name: "jira", projectId, title: name })} style={styles.jiraShortcut}><Text style={styles.jiraDiamond}>◆</Text><Text style={styles.jiraLabel}>Jira</Text></Pressable>}
      <Pressable accessibilityLabel="Open terminal" onPress={terminal} style={styles.round}><Text style={styles.termMark}>{">_"}</Text></Pressable>
      {info?.removable && <Pressable accessibilityLabel="Project options" disabled={busy} onPress={() => Alert.alert(name, null, [
        { text: "Remove project", style: "destructive", onPress: remove },
        { text: "Cancel", style: "cancel" },
      ])} style={styles.round}><Text style={styles.roundText}>⋯</Text></Pressable>}
    </View>
    {problem && <View style={styles.banner}><Text style={styles.bannerText}>{problem.message}</Text></View>}
    <ScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
      {!info && !problem && <ActivityIndicator color={C.muted} style={styles.gap}/>}
      {agents.length > 0 && <Section title="Running agents"/>}
      {agents.map((row) => <Pressable key={row.id} onPress={() => open({ name: "chat", projectId, title: name, target: { sessionId: row.id } })} onLongPress={() => close(row, agentName(row.tool))} style={[styles.row, styles.projectAgentCard]}><AgentMark tool={row.tool}/><View style={styles.rowBody}><View style={styles.rowHead}><Text style={styles.rowName} numberOfLines={1}><Text style={{ color: (AGENT_LOOK[row.tool] || {}).tint || C.text }}>{agentName(row.tool)}</Text>{row.title ? <Text style={styles.rowSub}>{"  ·  " + row.title}</Text> : null}</Text><Text style={styles.rowTime}>{row.working ? "now" : when(row.at || row.startedAt)}</Text></View><View style={styles.rowHead}><Text style={[styles.rowPreview, row.working && styles.working]} numberOfLines={1}>{row.working ? "Running…" : row.preview || "Ready, waiting for your message"}</Text><View style={[styles.dot, !row.working && styles.dotIdle]}/></View></View></Pressable>)}
      {terminals.length > 0 && <Section title="Terminals"/>}
      {terminals.map((row) => <Pressable key={row.id} onPress={() => open({ name: "terminal", id: row.id, title: name })} style={styles.row}><TerminalMark/><View style={styles.rowBody}><Text style={styles.rowName}>{row.name || "Terminal"}</Text><Text style={styles.rowPreview}>{when(row.startedAt)} opened</Text></View><Pressable onPress={() => close(row, "Terminal")} hitSlop={10}><Text style={styles.closeX}>✕</Text></Pressable></Pressable>)}
      {conversations.length > 0 && <Pressable onPress={() => setHistory(!history)} style={styles.fold}><Text style={styles.section}>Previous conversations · {conversations.length}</Text><Text style={styles.foldIcon}>{history ? "⌃" : "⌄"}</Text></Pressable>}
      {history && conversations.map((row) => <Pressable key={row.conversation} onPress={() => open({ name: "chat", projectId, title: name, target: { conversation: row.conversation } })} style={styles.row}><AgentMark tool={row.tool}/><View style={styles.rowBody}><View style={styles.rowHead}><Text style={styles.rowName} numberOfLines={1}><Text style={{ color: (AGENT_LOOK[row.tool] || {}).tint || C.text }}>{agentName(row.tool)}</Text>{row.title ? <Text style={styles.rowSub}>{"  ·  " + row.title}</Text> : null}</Text><Text style={styles.rowTime}>{when(row.at)}</Text></View><Text style={styles.rowPreview} numberOfLines={1}>{row.preview || ""}</Text></View></Pressable>)}
      {info && !agents.length && !terminals.length && !conversations.length && <View style={styles.empty}><ProjectIcon id={projectId} size={64}/><Text style={styles.emptyTitle}>What shall we do?</Text><Text style={styles.emptyText}>Write the task below; {agentName(tool)} starts in this project.</Text></View>}
    </ScrollView>
    <Composer placeholder={`New task · ${agentName(tool)}`} busy={busy} onSend={start} tool={tool} agent={agent} onPickAgent={() => pickAgent(setAgent)}/>
  </KeyboardAvoidingView></SafeAreaView>;
}

// Steps between two messages fold into one line; tapping shows them all.
function Steps({ items, live }) {
  const [open, setOpen] = useState(false);
  return <Pressable onPress={() => setOpen(!open)} style={styles.steps}>{open ? items.map((item, index) => <Text key={index} style={styles.stepText} numberOfLines={2}>›  {item.text}</Text>) : <Text style={[styles.stepText, live && styles.working]} numberOfLines={1}>{live ? "●  " : "›  "}{items.at(-1).text}{items.length > 1 ? `  ·  ${items.length} steps` : ""}</Text>}</Pressable>;
}

// One conversation. Writing to an earlier one resumes it; the chat then follows the live agent.
function Chat({ call, projectId, name, target: initial, pending: first, open, onBack }) {
  const [target, setTarget] = useState(initial), [chat, setChat] = useState(null), [problem, setProblem] = useState(null), [busy, setBusy] = useState(false), [pending, setPending] = useState(first ? [{ text: first, at: Date.now() }] : []);
  const scroller = useRef(null);
  const load = async () => {
    try {
      const next = await call("chat.read", { projectId, ...target });
      setChat(next);
      setProblem(null);
      // A sent message shows at once and leaves when the agent's log has it.
      setPending((items) => items.filter((item) => Date.now() - item.at < 120000 && !next.messages.some((message) => message.role === "user" && message.text.trim() === item.text)));
    } catch (error) { setProblem(error); }
  };
  useEffect(() => { load(); const timer = setInterval(load, 1500); return () => clearInterval(timer); }, [JSON.stringify(target)]);
  const live = !!chat?.sessionId;
  const send = async (text, image) => {
    setBusy(true);
    try {
      const sent = await call("chat.send", { projectId, text, ...(image && { image }), ...(live ? { sessionId: chat.sessionId } : target.conversation ? { conversation: target.conversation } : {}) });
      if (isSlash(text)) open({ name: "terminal", id: sent.sessionId, title: name, tool: chat?.tool });
      else setPending((items) => [...items, { text: text || "Image added", at: Date.now() }]);
      if (sent.sessionId !== target.sessionId) setTarget({ sessionId: sent.sessionId });
      return true;
    } catch (error) { Alert.alert("Could not send", error.message); return false; }
    finally { setBusy(false); }
  };
  const answer = async (key) => { try { await call("session.key", { id: chat.sessionId, key }); load(); } catch (error) { Alert.alert("Could not send", error.message); } };
  const menu = () => Alert.alert(chat?.title || name, null, [
    ...(live ? [{ text: "Interrupt the running job", onPress: () => answer("ctrl-c") }, { text: "Close agent", style: "destructive", onPress: async () => { try { await call("agent.stop", { id: chat.sessionId }); onBack(); } catch (error) { Alert.alert("Could not close", error.message); } } }] : []),
    { text: "Cancel", style: "cancel" },
  ]);
  // Messages with steps grouped, and a date line where the day changes or after a long pause.
  const rows = [];
  let last = null;
  for (const message of chat?.messages || []) {
    if (message.at && (!last || Date.parse(message.at) - Date.parse(last) > 3600000)) rows.push({ kind: "date", at: message.at });
    if (message.at) last = message.at;
    if (message.role === "step" && rows.at(-1)?.kind === "steps") rows.at(-1).items.push(message);
    else rows.push(message.role === "step" ? { kind: "steps", items: [message] } : { kind: message.role, text: message.text });
  }
  for (const item of pending) rows.push({ kind: "user", text: item.text, pending: true });
  const status = !chat ? "" : chat.working ? "running…" : live ? "ready" : "off · continues when you write";
  return <SafeAreaView style={styles.safe}><StatusBar style="light"/><KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === "ios" ? "padding" : undefined}>
    <View style={styles.chatTop}><Round onPress={onBack}>‹</Round><View style={styles.chatTitle}><Text style={styles.chatName} numberOfLines={1}>{chat?.title || name}</Text><Text style={[styles.chatStatus, chat?.working && styles.working]} numberOfLines={1}>{chat?.tool ? agentName(chat.tool) + " · " : ""}{status}</Text></View>{live && <Pressable onPress={() => open({ name: "terminal", id: chat.sessionId, title: chat.title || name, tool: chat.tool })} hitSlop={8} style={styles.round}><Text style={styles.termMark}>{">_"}</Text></Pressable>}<Round onPress={menu}>•••</Round></View>
    {problem && <View style={styles.banner}><Text style={styles.bannerText}>{problem.message}</Text></View>}
    <ScrollView ref={scroller} contentContainerStyle={styles.messages} onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: false })} keyboardDismissMode="interactive">
      {!chat && !problem && <ActivityIndicator color={C.muted} style={styles.gap}/>}
      {chat && !chat.readable && <View style={styles.note}><Text style={styles.noteText}>{agentName(chat.tool)} keeps no conversation record; you can follow what it does in the terminal screen at the top right.</Text></View>}
      {chat?.readable && !rows.length && <View style={styles.empty}><AgentMark tool={chat.tool} size={64}/><Text style={styles.emptyTitle}>{live ? `${agentName(chat.tool)} ready.` : "What shall we do?"}</Text><Text style={styles.emptyText}>{live ? "Your message goes to this agent." : "The message you write starts a new agent."}</Text></View>}
      {rows.map((row, index) => row.kind === "date" ? <Text key={index} style={styles.date}>{dayTitle(row.at)}</Text>
        : row.kind === "steps" ? <Steps key={index} items={row.items} live={chat?.working && index === rows.length - 1}/>
        : row.kind === "user" ? <View key={index} style={[styles.userBubble, row.pending && styles.pending]}><Text selectable style={styles.userText}>{row.text}</Text></View>
        : <View key={index} style={styles.agentBubble}><Rich text={row.text} style={styles.agentText}/></View>)}
      {chat?.prompt && <View style={styles.prompt}><Text style={styles.promptKicker}>{agentName(chat.tool)} soruyor</Text><Text style={styles.promptTitle}>{chat.prompt.question}</Text>{chat.prompt.options.map((option) => <Pressable key={option.key} onPress={() => answer(option.key)} style={styles.option}><Text style={styles.optionNo}>{option.key}</Text><Text style={styles.optionText}>{option.label}</Text></Pressable>)}</View>}
      {chat?.working && !chat?.prompt && <Text style={styles.typing}>● ● ●</Text>}
    </ScrollView>
    <Composer placeholder={`${agentName(chat?.tool || "claude")}'a yaz`} busy={busy} onSend={send} tool={chat?.tool}/>
  </KeyboardAvoidingView></SafeAreaView>;
}

// The drawn screen of a terminal; what is written below runs as a command (or goes to the CLI in it).
function TerminalScreen({ call, id, title, tool, onBack }) {
  const [lines, setLines] = useState(null), [problem, setProblem] = useState(null), [busy, setBusy] = useState(false);
  const seq = useRef(null), scroller = useRef(null);
  const read = async () => {
    try {
      const next = await call("session.read", { id, ...(seq.current === null ? {} : { seq: seq.current }) });
      setProblem(null);
      seq.current = next.seq;
      if (!next.unchanged) setLines(next.lines);
    } catch (error) { setProblem(error); }
  };
  useEffect(() => { read(); const timer = setInterval(read, 1200); return () => clearInterval(timer); }, [id]);
  const act = async (action, args) => { setBusy(true); try { await call(action, { id, ...args }); read(); return true; } catch (error) { Alert.alert("Could not send", error.message); return false; } finally { setBusy(false); } };
  const menu = () => Alert.alert(title, null, [{ text: "Interrupt the running command", onPress: () => act("session.key", { key: "ctrl-c" }) }, { text: "Close terminal", style: "destructive", onPress: async () => { if (await act("agent.stop")) onBack(); } }, { text: "Cancel", style: "cancel" }]);
  return <SafeAreaView style={styles.safe}><StatusBar style="light"/><KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === "ios" ? "padding" : undefined}>
    <View style={styles.chatTop}><Round onPress={onBack}>‹</Round><View style={styles.chatTitle}><Text style={styles.chatName} numberOfLines={1}>{title}</Text><Text style={styles.chatStatus}>terminal screen</Text></View><Round onPress={menu}>•••</Round></View>
    {problem && <View style={styles.banner}><Text style={styles.bannerText}>{problem.message}</Text></View>}
    <ScrollView ref={scroller} style={styles.screen} contentContainerStyle={styles.screenInner} onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: false })}><ScrollView horizontal showsHorizontalScrollIndicator={false}><Text selectable style={styles.screenText}>{lines === null ? "Loading screen…" : lines.join("\n") || " "}</Text></ScrollView></ScrollView>
    {tool && <View style={styles.terminalKeys}>{[["up","↑"],["down","↓"],["enter","Enter"],["escape","Esc"]].map(([key, label]) =>
      <Button key={key} disabled={busy} onPress={() => act("session.key", { key })}>{label}</Button>)}</View>}
    <Composer placeholder="Write a command" busy={busy} tool={tool} allowImage={false} onSend={(text) => act("session.write", { text })}/>
  </KeyboardAvoidingView></SafeAreaView>;
}

// Every open terminal and agent across projects; agents open as chat, terminals as their screen.
// Token counts written the way the desktop writes them (Turkish compact: B = bin, Mn = milyon, Mr = milyar).
const short = (n) => {
  const value = Number(n) || 0;
  const [unit, size] = value >= 1e9 ? [" Mr", 1e9] : value >= 1e6 ? [" Mn", 1e6] : value >= 1e3 ? [" B", 1e3] : ["", 1];
  return (Math.round((value / size) * 10) / 10).toString().replace(".", ",") + unit;
};
// Durations, money and limits written as the desktop's Activity writes them.
const span = (ms) => { const minutes = Math.max(0, Math.round(ms / 60000)), days = Math.floor(minutes / 1440), hours = Math.floor((minutes % 1440) / 60); return days ? days + "g " + hours + "sa" : hours ? hours + "sa " + (minutes % 60) + "dk" : (minutes % 60) + "dk"; };
const usd = (n) => "$" + (n < 10 ? (Math.round(n * 100) / 100).toFixed(2) : Math.round(n).toString()).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
const TOOL_NAMES = { claude: "Claude Code", codex: "Codex CLI", gemini: "Gemini CLI", opencode: "OpenCode" };
const Kpi = ({ label, value, sub, tone }) => <View style={styles.kpi}><Text style={styles.kpiLabel}>{label}</Text><Text style={[styles.kpiValue, tone === "warn" && { color: "#e8c46a" }, tone === "live" && { color: C.positive }]} numberOfLines={1}>{value}</Text>{!!sub && <Text style={styles.kpiSub} numberOfLines={1}>{sub}</Text>}</View>;
// A limit as the desktop shows it: what is left, a reset that already passed counts as full again.
function LimitRow({ limit, color }) {
  const now = Date.now(), reset = limit.resetsAt ? Date.parse(limit.resetsAt) : null, elapsed = reset !== null && reset <= now;
  const used = elapsed ? 0 : Math.max(0, Math.min(100, limit.usedPercent ?? 0)), left = 100 - used;
  const runsOut = !elapsed && limit.runsOutAt ? Date.parse(limit.runsOutAt) : null;
  const tone = elapsed ? C.positive : used >= 90 || (runsOut && runsOut - now < 3600000) ? C.danger : used >= 70 || runsOut ? "#e8c46a" : color || C.accent;
  return <View style={styles.limit}>
    <View style={styles.rowHead}><Text style={styles.limitLabel}>{limit.label}</Text><Text style={styles.limitLeft}>%{Math.round(left)}</Text></View>
    <View style={styles.track}><View style={[styles.fillBar, { width: left + "%", backgroundColor: tone }]}/></View>
    <Text style={styles.limitValue}>{elapsed ? "reset" : reset !== null ? "↻ " + span(reset - now) : ""}{!elapsed && limit.perHour > 0 ? " · +%" + limit.perHour + "/sa" : ""}{runsOut ? <Text style={{ color: tone }}>{" · at this rate " + span(Math.max(0, runsOut - now)) + " ends in"}</Text> : null}</Text>
  </View>;
}
// Three rising bars: the button that opens Activity.
const ActivityMark = () => <View style={styles.bars}>{[8, 13, 18].map((height) => <View key={height} style={[styles.bar, { height }]}/>)}</View>;

// Activity: the desktop's AI usage — each CLI's limits, tokens today and this week, what runs now, recent sessions.
function Activity({ call, onBack }) {
  const [data, setData] = useState(null), [problem, setProblem] = useState(null);
  const load = async () => { try { setData(await call("activity.read")); setProblem(null); } catch (error) { setProblem(error.message); } };
  useEffect(() => { load(); const timer = setInterval(load, 30000); return () => clearInterval(timer); }, []);
  const tools = (data?.tools || []).filter((tool) => tool.limits.length || tool.week);
  const now = Date.now();
  const live = (data?.tools || []).flatMap((tool) => tool.limits.filter((limit) => !(limit.resetsAt && Date.parse(limit.resetsAt) <= now)).map((limit) => ({ ...limit, tool: tool.id })));
  const tightest = live.sort((a, b) => b.usedPercent - a.usedPercent)[0];
  const running = data?.running || [];
  return <SafeAreaView style={styles.safe}><StatusBar style="light"/>
    <View style={styles.chatTop}><Round onPress={onBack}>‹</Round><View style={styles.chatTitle}><Text style={styles.chatName}>AI monitoring</Text><Text style={styles.chatStatus}>{data ? "instant · " + when(data.checkedAt) : "Loading…"}</Text></View><Pressable onPress={load} hitSlop={8} style={styles.round}><Text style={styles.roundText}>↻</Text></Pressable></View>
    <ScrollView contentContainerStyle={styles.list}>
      {problem && <Text style={styles.emptyText}>{problem}</Text>}
      {!data && !problem && <ActivityIndicator color={C.muted} style={styles.gap}/>}
      {data && <View style={styles.kpis}>
        <Kpi label="Today" value={short(data.today.tokens) + " token"} sub={data.today.turns + " tur"}/>
        <Kpi label="Today · API equivalent" value={usd(data.today.cost)} sub={data.today.unpriced ? short(data.today.unpriced) + " tokens unpriced" : "verified price"}/>
        <Kpi label="This month · API equivalent" value={usd(data.month.cost)} sub={data.month.unpriced ? short(data.month.unpriced) + " tokens unpriced" : data.month.turns + " tur"}/>
        <Kpi label="Monthly subscription" value={data.subscription ? "≈ " + usd(data.subscription) : "—"} sub="list price"/>
        <Kpi label="Running now" value={String(running.length)} sub={running.length ? [...new Set(running.map((item) => TOOL_NAMES[item.tool] || item.tool))].join(", ") : "no active CLI"} tone={running.length ? "live" : undefined}/>
        <Kpi label="Nearest limit" value={tightest ? "%" + (100 - Math.round(tightest.usedPercent)) + " left" : "—"} sub={tightest ? (TOOL_NAMES[tightest.tool] || tightest.tool) + " · " + tightest.label : ""} tone={tightest && (tightest.usedPercent >= 90 || tightest.runsOutAt) ? "warn" : undefined}/>
      </View>}
      {tools.map((tool) => { const look = AGENT_LOOK[tool.id] || {}; return <View key={tool.id} style={[styles.useCard, { borderLeftColor: look.color || C.line }]}>
        <View style={styles.useHead}><AgentMark tool={tool.id} size={30}/><View style={styles.rowBody}><Text style={[styles.rowName, { color: look.tint || C.text }]}>{TOOL_NAMES[tool.id] || agentName(tool.id)}</Text>{tool.plan && <Text style={styles.rowPreview}>{tool.plan}</Text>}</View></View>
        {tool.limits.map((limit) => <LimitRow key={limit.label} limit={limit} color={look.color}/>)}
        <View style={styles.useNumbers}><View><Text style={styles.useBig}>{short(tool.today)}</Text><Text style={styles.useSmall}>tokens today</Text></View><View><Text style={styles.useBig}>{short(tool.week)}</Text><Text style={styles.useSmall}>7-day tokens</Text></View><View><Text style={styles.useBig}>{tool.turns}</Text><Text style={styles.useSmall}>7-day turns</Text></View></View>
      </View>; })}
      {!!data?.recent?.length && <><Text style={styles.section}>Recent sessions</Text>{data.recent.map((item, index) => <View key={index} style={styles.row}><AgentMark tool={item.tool} size={30}/><View style={styles.rowBody}><View style={styles.rowHead}><Text style={styles.rowName} numberOfLines={1}>{item.project || agentName(item.tool)}</Text><Text style={styles.rowTime}>{when(item.last)}</Text></View><Text style={styles.rowPreview}>{item.turns} tur · {short(item.tokens)} token</Text></View></View>)}</>}
    </ScrollView>
  </SafeAreaView>;
}

function Terminals({ state, open, onBack }) {
  const projects = state?.projects || [], sessions = state?.sessions || [];
  const name = (id) => projects.find((item) => item.id === id)?.name || "";
  return <SafeAreaView style={styles.safe}><StatusBar style="light"/>
    <View style={styles.chatTop}><Round onPress={onBack}>‹</Round><View style={styles.chatTitle}><Text style={styles.chatName}>Open sessions</Text><Text style={styles.chatStatus}>{sessions.length} open</Text></View><View style={styles.roundSpace}/></View>
    <ScrollView contentContainerStyle={styles.list}>{sessions.length ? sessions.map((session) => { const tool = session.provider === "shell" ? session.cli : session.provider; return <Pressable key={session.id} onPress={() => open(tool ? { name: "chat", projectId: session.projectId, title: name(session.projectId), target: { sessionId: session.id } } : { name: "terminal", id: session.id, title: name(session.projectId) })} style={styles.row}>{tool ? <AgentMark tool={tool}/> : <TerminalMark/>}<View style={styles.rowBody}><Text style={styles.rowName}>{name(session.projectId)}</Text><Text style={styles.rowPreview}>{tool ? agentName(tool) : "Terminal"} · {when(session.startedAt)}</Text></View></Pressable>; }) : <Text style={styles.emptyText}>No open sessions. Enter a project and start one.</Text>}</ScrollView>
  </SafeAreaView>;
}

// Screens stack: projects → project → chat or terminal.
function Home({ connection, disconnect }) {
  const [state, setState] = useState(null), [problem, setProblem] = useState(null), [stack, setStack] = useState([]), [search, setSearch] = useState("");
  const [appearance, setAppearance] = useState({}), [editing, setEditing] = useState(null);
  const appearanceKey = "arke-looks-" + String(connection.device?.id || "local").replace(/[^a-zA-Z0-9._-]/g, "");
  useEffect(() => { SecureStore.getItemAsync(appearanceKey).then(value => { if (value) setAppearance(JSON.parse(value)); }).catch(() => {}); }, [appearanceKey]);
  const saveAppearance = async (value) => {
    const next = { ...appearance };
    if (value) next[editing.projectId] = value;
    else delete next[editing.projectId];
    try { await SecureStore.setItemAsync(appearanceKey, JSON.stringify(next)); setAppearance(next); setEditing(null); }
    catch (error) { Alert.alert("Could not save", error.message); }
  };
  const call = (action, args) => request(connection, action, args, send, action === "jira.create" ? 90000 : action === "activity.read" || action === "jira.types" ? 35000 : 15000);
  // Polling shows trouble as a banner instead of a dialog every few seconds.
  const viewing = useRef(null);
  const refresh = async () => {
    try { const next = await call("status.read"); setState(next); setProblem(null); announce(next.chats, viewing.current).catch(() => {}); }
    catch (error) { setProblem(error); }
  };
  useEffect(() => { refresh(); const timer = setInterval(refresh, 4000); return () => clearInterval(timer); }, []);
  const open = (view) => setStack((items) => [...items, view]);
  const back = () => { setStack((items) => items.slice(0, -1)); refresh(); };
  const view = stack.at(-1);
  const iconMotion = useProjectIconMotion(!view && !editing && !!state?.chats?.length);
  viewing.current = view?.projectId || (view?.name === "project" ? view.id : null);
  // A tapped reply notification opens its project.
  useEffect(() => {
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const { projectId, name } = response.notification.request.content.data || {};
      if (projectId) setStack([{ name: "project", id: projectId, title: name }]);
    });
    return () => subscription.remove();
  }, []);
  if (view?.name === "project") return <Project key={view.id} call={call} projectId={view.id} name={view.title} open={open} onBack={back}/>;
  if (view?.name === "jira") return <JiraProject key={view.projectId} call={call} projectId={view.projectId} title={view.title} onBack={back}/>;
  if (view?.name === "chat") return <Chat key={JSON.stringify(view.target)} call={call} projectId={view.projectId} name={view.title} target={view.target} pending={view.pending} open={open} onBack={back}/>;
  if (view?.name === "terminal") return <TerminalScreen key={view.id} call={call} id={view.id} title={view.title} tool={view.tool} onBack={back}/>;
  if (view?.name === "sessions") return <Terminals state={state} open={open} onBack={back}/>;
  if (view?.name === "desktop") return <DesktopScreen call={call} onBack={back}/>;
  if (view?.name === "activity") return <Activity call={call} onBack={back}/>;
  if (view?.name === "account") return <GithubAccount call={call} allowed={state?.githubAllowed === true} onBack={back} disconnect={disconnect} device={connection.device} Button={Button}/>;
  const chats = (state?.chats || []).filter((chat) => !search.trim() || chat.name.toLowerCase().includes(search.trim().toLowerCase()));
  // A new project is an empty folder under ArkeLab-Projects on the computer, opened right away.
  const newProject = () => Alert.prompt("New project", "A folder with this name is created in ArkeLab-Projects on the computer.", async (title) => {
    if (!title?.trim()) return;
    try { const made = await call("project.create", { name: title.trim() }); await refresh(); open({ name: "project", id: made.projectId, title: made.name }); }
    catch (error) { Alert.alert("Could not open project", error.message); }
  });
  const pickProject = () => Alert.alert("Project", null, [{ text: "＋ New project", onPress: newProject }, ...(state?.projects || []).slice(0, 8).map((project) => ({ text: project.name, onPress: () => open({ name: "project", id: project.id, title: project.name }) })), { text: "Cancel", style: "cancel" }]);
  const account = () => open({ name: "account" });
  const openCount = state?.sessions?.length || 0;
  return <SafeAreaView style={styles.safe}><StatusBar style="light"/><KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === "ios" ? "padding" : undefined}>
    <View style={styles.homeTop}><Pressable onPress={account} style={styles.me}><Text style={styles.meText}>{(connection.device?.name || "A").slice(0, 1).toUpperCase()}</Text><View style={[styles.meDot, problem && styles.meDotOff]}/></Pressable><View style={styles.topActions}><Pressable onPress={() => open({ name: "activity" })} hitSlop={8} style={styles.round} accessibilityLabel="Activity"><ActivityMark/></Pressable><Pressable onPress={() => open({ name: "desktop" })} hitSlop={8} style={styles.round} accessibilityLabel="The computer's screen"><ScreenMark/></Pressable><Round onPress={pickProject}>+</Round></View></View>
    {problem && <View style={styles.banner}><Text style={styles.bannerText}>{problem.revoked ? "This phone's access was removed or the profile changed on the desktop." : problem.message}</Text>{problem.revoked ? <Button onPress={disconnect}>Pair again</Button> : <Button onPress={refresh}>Try again</Button>}</View>}
    <ScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
      {!state && !problem && <ActivityIndicator color={C.muted} style={styles.gap}/>}
      {chats.map((chat) => <View key={chat.projectId} style={styles.row}>
        <Pressable accessibilityLabel={chat.name + " edit icon"} onPress={() => setEditing(chat)}><ProjectIcon id={chat.projectId} appearance={appearance[chat.projectId]} motion={iconMotion}/></Pressable>
        <Pressable style={styles.rowBody} onPress={() => open({ name: "project", id: chat.projectId, title: chat.name })}><View style={styles.rowHead}><Text style={styles.rowName} numberOfLines={1}>{chat.name}</Text><Text style={styles.rowTime}>{chat.working ? "now" : when(chat.at)}</Text></View><View style={styles.rowHead}><Text style={[styles.rowPreview, chat.working && styles.working]} numberOfLines={1}>{chat.working ? "Running…" : chat.preview || "No conversations yet"}</Text>{chat.live.length > 0 && <AgentChips live={chat.live}/>}</View></Pressable>
      </View>)}
    </ScrollView>
    {editing && <ProjectAppearance project={editing} current={appearance[editing.projectId]} save={saveAppearance} close={() => setEditing(null)}/>}
    <View style={styles.bottom}><Pressable onPress={() => open({ name: "sessions" })} style={styles.gridButton}><Text style={styles.termMark}>{">_"}</Text>{openCount > 0 && <Text style={styles.badge}>{openCount}</Text>}</Pressable><View style={styles.searchPill}><Text style={styles.searchIcon}>⌕</Text><TextInput value={search} onChangeText={setSearch} style={styles.search} placeholder="Search projects" placeholderTextColor={C.muted}/></View></View>
  </KeyboardAvoidingView></SafeAreaView>;
}

export default function App() {
  const [connection, setConnection] = useState(null), [loaded, setLoaded] = useState(false);
  useEffect(() => { SecureStore.getItemAsync(KEY).then((value) => { if (value) setConnection(JSON.parse(value)); }).catch(() => {}).finally(() => setLoaded(true)); }, []);
  // Upright everywhere except the computer's screen, which turns itself sideways.
  useEffect(() => { ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {}); }, []);
  const network = useNetwork(connection?.netName);
  useEffect(() => { startReplyNotifications(connection).catch(() => {}); }, [connection?.token]);
  const disconnect = async () => { await SecureStore.deleteItemAsync(KEY); await network.forget(); setConnection(null); };
  if (!loaded) return <SafeAreaView style={styles.safe}/>;
  if (connection) return network.ready || !needsNetwork(connection.endpoint) ? <Home connection={connection} disconnect={disconnect}/> : <NetworkGate network={network} onPairAgain={disconnect}/>;
  return <SafeAreaView style={styles.safe}><StatusBar style="light"/><Pairing network={network} onConnected={setConnection}/></SafeAreaView>;
}

const styles = StyleSheet.create({
  modalBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "#0009" },
  appearanceSheet: { marginTop: "auto", borderTopLeftRadius: 26, borderTopRightRadius: 26, backgroundColor: C.raised, padding: 22, paddingBottom: 42, gap: 12 },
  appearanceTitle: { color: C.text, fontSize: 20, fontWeight: "700" },
  appearanceHeading: { alignItems: "center", gap: 4 },
  appearanceActions: { flexDirection: "row", justifyContent: "space-between", paddingTop: 8 },
  swatches: { alignSelf: "center", width: "100%", maxWidth: 330, flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 6 },
  swatch: { width: "14.5%", height: 44, borderRadius: 13, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "transparent" },
  selectedSwatch: { borderColor: "#d6a584", backgroundColor: C.bg },
  colorDisc: { width: 24, height: 24, borderRadius: 12 },
  projectTop: { flexDirection: "row", alignItems: "center", gap: 8, padding: 14 },
  projectTitle: { flex: 1, minWidth: 0, gap: 3 },
  projectName: { color: C.text, fontSize: 19, fontWeight: "700" },
  jiraShortcut: { height: 44, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: "#202a3c", borderRadius: 13 },
  jiraDiamond: { color: "#92b4ff", fontSize: 14 },
  jiraLabel: { color: "#d2e1ff", fontSize: 13, fontWeight: "700" },
  projectAgentCard: { borderRadius: 16, borderWidth: 1, borderColor: C.line, backgroundColor: C.raised, paddingHorizontal: 12, marginVertical: 4 },
  composerWrap: { backgroundColor: C.bg },
  composerTool: { width: 27, minHeight: 40, alignItems: "center", justifyContent: "center" },
  composerGlyph: { color: C.muted, fontFamily: MONO, fontSize: 17 },
  terminalKeys: { flexDirection: "row", justifyContent: "center", gap: 8, paddingTop: 7 },
  commandRow: { paddingHorizontal: 16, paddingVertical: 6, gap: 7 },
  command: { paddingVertical: 7, paddingHorizontal: 9, backgroundColor: C.raised, borderRadius: 8 },
  commandText: { color: C.text, fontFamily: MONO, fontSize: 13 },
  attachment: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, gap: 9 },
  attachmentPreview: { width: 43, height: 43, borderRadius: 7 },

  kpis: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 },
  kpi: { flexBasis: "48%", flexGrow: 1, backgroundColor: C.surface, borderRadius: 12, borderWidth: 1, borderColor: C.line, padding: 12, gap: 4 },
  kpiLabel: { color: C.muted, fontSize: 11 }, kpiValue: { color: C.text, fontSize: 20, fontWeight: "700" }, kpiSub: { color: C.muted, fontSize: 11 },
  limitLeft: { color: C.text, fontSize: 13, fontWeight: "700" },
  bars: { flexDirection: "row", alignItems: "flex-end", gap: 3, height: 18 }, bar: { width: 4, borderRadius: 2, backgroundColor: C.text },
  useCard: { backgroundColor: C.surface, borderRadius: 14, borderWidth: 1, borderColor: C.line, borderLeftWidth: 3, padding: 14, gap: 12, marginBottom: 12 },
  useHead: { flexDirection: "row", alignItems: "center", gap: 12 },
  useNumbers: { flexDirection: "row", justifyContent: "space-between" }, useBig: { color: C.text, fontSize: 20, fontWeight: "700" }, useSmall: { color: C.muted, fontSize: 11, marginTop: 2 },
  limit: { gap: 6 }, limitLabel: { color: C.text, fontSize: 13 }, limitValue: { color: C.muted, fontSize: 12 },
  track: { height: 6, borderRadius: 3, backgroundColor: C.raised, overflow: "hidden" }, fillBar: { height: 6, borderRadius: 3 },
  section: { color: C.muted, fontSize: 12, fontWeight: "700", letterSpacing: 0.6, textTransform: "uppercase", marginTop: 8, marginBottom: 4 },
  chips: { flexDirection: "row", alignItems: "center" }, chip: { borderRadius: 13, borderWidth: 2, borderColor: C.bg }, chipNext: { marginLeft: -6 }, chipMore: { color: C.muted, fontSize: 12, marginLeft: 4 },
  agentRow: { borderLeftWidth: 3, paddingLeft: 10, borderRadius: 4 }, rowSub: { color: C.muted, fontWeight: "400" },
  safe: { flex: 1, backgroundColor: C.bg }, fill: { flex: 1 }, gap: { height: 24 },
  pairing: { flexGrow: 1, justifyContent: "center", padding: 26, backgroundColor: C.bg },
  appIcon: { width: 72, height: 72, borderRadius: 18 }, brand: { color: C.accent, fontSize: 12, fontWeight: "700", letterSpacing: 2.4, marginTop: 22 },
  title: { fontSize: 34, lineHeight: 40, color: C.text, fontWeight: "700", letterSpacing: -0.9, marginTop: 8 }, subtitle: { color: C.muted, fontSize: 15, lineHeight: 22, marginTop: 10 },
  stepsCard: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 18, padding: 14, gap: 12, marginTop: 26, marginBottom: 18 }, stepRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  stepNo: { width: 26, height: 26, borderRadius: 13, overflow: "hidden", backgroundColor: C.raised, color: C.accent, fontWeight: "700", textAlign: "center", lineHeight: 26 }, stepRowText: { flex: 1, color: C.text, fontSize: 14, lineHeight: 20 },
  pairInput: { height: 100, borderRadius: 16, borderWidth: 1, borderColor: C.line, color: C.text, padding: 14, textAlignVertical: "top", marginVertical: 12, backgroundColor: C.surface }, pasteLink: { color: C.muted, fontSize: 13, textAlign: "center", marginTop: 16, textDecorationLine: "underline" },
  scanner: { flex: 1, backgroundColor: "#000" }, scanShade: { flex: 1, backgroundColor: "#191918d9", alignItems: "center", justifyContent: "flex-end", paddingBottom: 26, gap: 6 }, scanBottom: { justifyContent: "flex-start", paddingTop: 30, flexDirection: "row", gap: 10 },
  scanTitle: { color: C.text, fontSize: 20, fontWeight: "700" }, scanHint: { color: C.muted, fontSize: 14 },
  scanRow: { flexDirection: "row", height: 270 }, scanShadeSide: { flex: 1, backgroundColor: "#191918d9" }, scanFrame: { width: 270, height: 270 },
  corner: { position: "absolute", width: 40, height: 40, borderColor: C.accent }, tl: { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 22 }, tr: { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 22 }, bl: { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 22 }, br: { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 22 },
  button: { minHeight: 40, paddingHorizontal: 15, borderRadius: 20, justifyContent: "center", alignItems: "center", backgroundColor: C.raised }, buttonText: { color: C.text, fontSize: 13, fontWeight: "600" }, primary: { backgroundColor: C.accent, minHeight: 50, borderRadius: 25 }, primaryText: { color: "#241a12", fontSize: 15, fontWeight: "700" }, danger: { backgroundColor: "#3a2422" }, disabled: { opacity: 0.4 },
  round: { width: 46, height: 46, borderRadius: 23, backgroundColor: C.surface, alignItems: "center", justifyContent: "center" , borderWidth: 1, borderColor: C.line }, roundText: { color: C.text, fontSize: 22, lineHeight: 26 },
  eye: { width: 6, borderRadius: 3, backgroundColor: "#1d1d1d", transform: [{ rotate: "-12deg" }] },
  topActions: { flexDirection: "row", gap: 10 },
  homeTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 18, paddingTop: 8, paddingBottom: 6 },
  me: { width: 46, height: 46, borderRadius: 23, backgroundColor: C.raised, alignItems: "center", justifyContent: "center" , borderWidth: 1, borderColor: C.line }, meText: { color: C.text, fontSize: 18, fontWeight: "700" }, meDot: { position: "absolute", right: 0, bottom: 0, width: 13, height: 13, borderRadius: 7, backgroundColor: C.positive, borderWidth: 2, borderColor: C.bg }, meDotOff: { backgroundColor: C.danger },
  list: { paddingHorizontal: 18, paddingVertical: 8, paddingBottom: 30 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 13 }, rowBody: { flex: 1, gap: 4 }, rowHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  rowName: { flex: 1, color: C.text, fontSize: 17, fontWeight: "600" }, rowTime: { color: C.muted, fontSize: 13 }, rowPreview: { flex: 1, color: C.muted, fontSize: 15 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.positive }, dotIdle: { backgroundColor: C.line },
  bottom: { flexDirection: "row", gap: 10, paddingHorizontal: 16, paddingVertical: 10 },
  gridButton: { width: 52, height: 52, borderRadius: 26, backgroundColor: C.surface, alignItems: "center", justifyContent: "center" , borderWidth: 1, borderColor: C.line }, gridText: { color: C.text, fontSize: 22 }, badge: { position: "absolute", top: -2, right: -2, minWidth: 20, paddingHorizontal: 5, borderRadius: 10, overflow: "hidden", backgroundColor: C.positive, color: "#fff", fontSize: 11, fontWeight: "700", textAlign: "center", lineHeight: 20 },
  searchPill: { flex: 1, height: 52, borderRadius: 26, backgroundColor: C.surface, flexDirection: "row", alignItems: "center", paddingHorizontal: 18, gap: 10 , borderWidth: 1, borderColor: C.line }, searchIcon: { color: C.muted, fontSize: 20 }, search: { flex: 1, color: C.text, fontSize: 17 },
  banner: { marginHorizontal: 16, marginVertical: 6, borderRadius: 16, padding: 12, gap: 10, backgroundColor: "#2a2220" }, bannerText: { color: C.text, fontSize: 13, lineHeight: 19 },
  chatTop: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 6 }, chatTitle: { flex: 1, alignItems: "center" }, chatName: { color: C.text, fontSize: 16, fontWeight: "700" }, chatStatus: { color: C.muted, fontSize: 12, marginTop: 2 }, working: { color: C.positive },
  messages: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: 16, gap: 8 },
  date: { color: C.muted, fontSize: 13, textAlign: "center", marginVertical: 10 },
  agentBubble: { alignSelf: "flex-start", maxWidth: "88%", backgroundColor: C.surface, borderRadius: 22, paddingHorizontal: 15, paddingVertical: 11 , borderWidth: 1, borderColor: C.line }, agentText: { color: C.text, fontSize: 16, lineHeight: 23 },
  userBubble: { alignSelf: "flex-end", maxWidth: "82%", backgroundColor: "#33332f", borderRadius: 22, paddingHorizontal: 15, paddingVertical: 10 }, userText: { color: C.text, fontSize: 16, lineHeight: 22 }, pending: { opacity: 0.6 },
  bold: { fontWeight: "700" }, inlineCode: { fontFamily: MONO, fontSize: 14, color: "#e8d9a8" }, codeBlock: { fontFamily: MONO, fontSize: 12, lineHeight: 17, color: "#ddd", backgroundColor: "#1b1b1b", borderRadius: 10, padding: 10, marginVertical: 6 },
  steps: { alignSelf: "flex-start", maxWidth: "92%", paddingHorizontal: 6, paddingVertical: 2, gap: 3 }, stepText: { color: C.muted, fontSize: 13, lineHeight: 18 },
  typing: { color: C.positive, fontSize: 12, letterSpacing: 2, paddingHorizontal: 8, paddingVertical: 4 },
  prompt: { alignSelf: "stretch", backgroundColor: C.surface, borderRadius: 20, padding: 14, gap: 8, borderWidth: 1, borderColor: C.accent }, promptTitle: { color: C.text, fontSize: 15, fontWeight: "600", marginBottom: 2 }, option: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: C.raised, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 11 }, optionText: { flex: 1, color: C.text, fontSize: 15 }, optionNo: { width: 26, height: 26, borderRadius: 13, overflow: "hidden", backgroundColor: C.accent, color: "#241a12", fontWeight: "800", textAlign: "center", lineHeight: 26 }, promptKicker: { color: C.accent, fontSize: 12, fontWeight: "700" },
  note: { backgroundColor: C.surface, borderRadius: 18, padding: 14, gap: 10 }, noteText: { color: C.muted, fontSize: 14, lineHeight: 20 },
  empty: { alignItems: "center", gap: 10, paddingTop: 80 }, emptyTitle: { color: C.text, fontSize: 22, fontWeight: "700", marginTop: 8 }, emptyText: { color: C.muted, fontSize: 14, textAlign: "center", lineHeight: 20, paddingHorizontal: 30 },
  composer: { flexDirection: "row", alignItems: "flex-end", gap: 10, paddingHorizontal: 12, paddingTop: 6, paddingBottom: 10 },
  inputPill: { flex: 1, minHeight: 50, borderRadius: 25, backgroundColor: C.surface, flexDirection: "row", alignItems: "flex-end", paddingLeft: 6, paddingRight: 5, paddingVertical: 5, borderWidth: 1, borderColor: C.line }, input: { flex: 1, color: C.text, fontSize: 17, maxHeight: 140, paddingTop: 9, paddingBottom: 9 },
  send: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.accent, alignItems: "center", justifyContent: "center" }, sendText: { color: "#241a12", fontSize: 20, fontWeight: "700" },
  agentPick: { color: C.muted, fontSize: 12, textAlign: "center", paddingBottom: 4 }, link: { color: C.positive },
  screen: { flex: 1, marginHorizontal: 12, borderRadius: 20, backgroundColor: "#0e0e0e" }, screenInner: { padding: 12 }, screenText: { color: "#e6e3d8", fontFamily: MONO, fontSize: 10.5, lineHeight: 14 },
  mark: { alignItems: "center", justifyContent: "center" }, markText: { fontWeight: "700", textAlign: "center" }, markBorder: { borderWidth: 1, borderColor: "#4a4a45" }, termMark: { color: C.text, fontFamily: MONO, fontSize: 15, fontWeight: "700" },
  section: { color: C.muted, fontSize: 13, fontWeight: "600", marginTop: 14, marginBottom: 2 }, fold: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" }, foldIcon: { color: C.muted, fontSize: 18, marginTop: 12 }, closeX: { color: C.muted, fontSize: 16, padding: 6 }, roundSpace: { width: 46 },
  count: { minWidth: 22, paddingHorizontal: 6, borderRadius: 11, overflow: "hidden", backgroundColor: "#33332f", color: C.text, fontSize: 12, fontWeight: "700", textAlign: "center", lineHeight: 22 }, countOn: { backgroundColor: C.positive },
});
