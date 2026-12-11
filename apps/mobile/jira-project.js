import { useEffect, useRef, useState } from "react";
import { AppState, FlatList, Pressable, RefreshControl, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { C } from "./theme";

function CreateIssue({ call, projectId, column, onSaved }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [types, setTypes] = useState([]);
  const [type, setType] = useState("");
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const busy = useRef(false);
  const openForm = async () => {
    if (busy.current) return;
    busy.current = true;
    setOpen(true);
    setLoading(true);
    setNotice("");
    try {
      const { types: options } = await call("jira.types", { projectId, id: column.id });
      setTypes(options);
      setType((options.find(item => /^(task)$/i.test(item.name)) || options[0])?.id || "");
      if (!options.length) setNotice("Jira returned no issue types for this project.");
    } catch (error) { setNotice(error.message); }
    finally { busy.current = false; setLoading(false); }
  };
  const save = async () => {
    if (busy.current || !title.trim() || !type) return;
    busy.current = true;
    setLoading(true);
    setNotice("");
    try {
      const result = await call("jira.create", { projectId, id: column.id, column: column.createColumn, title: title.trim(), issueTypeId: type });
      setOpen(false);
      setTitle("");
      setNotice(result.message || (result.pending ? "Jira operation pending." : result.key + " created."));
      onSaved();
    } catch (error) { setNotice(error.message); }
    finally { busy.current = false; setLoading(false); }
  };
  return <View style={styles.createFooter}>
    {open ? <View style={styles.createForm}>
      <TextInput value={title} onChangeText={setTitle} placeholder="What needs doing?" placeholderTextColor={C.muted}
        accessibilityLabel="Task title" maxLength={255} returnKeyType="done" onSubmitEditing={save} style={styles.createInput}/>
      {!!types.length && <ScrollView horizontal keyboardShouldPersistTaps="handled" contentContainerStyle={styles.typeList}>
        {types.map(item => <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: item.id === type }}
          disabled={loading} onPress={() => setType(item.id)} style={[styles.tab, item.id === type && styles.activeTab]}><Text style={styles.tabLabel}>{item.name}</Text></Pressable>)}
      </ScrollView>}
      <View style={styles.createActions}>
        <Pressable disabled={loading} onPress={() => { setOpen(false); setNotice(""); }} style={styles.tab}><Text style={styles.tabLabel}>Cancel</Text></Pressable>
        {!types.length && !!notice && <Pressable disabled={loading} onPress={openForm} style={styles.tab}><Text style={styles.tabLabel}>Refresh</Text></Pressable>}
        <Pressable disabled={loading || !title.trim() || !type} onPress={save} style={[styles.tab, styles.activeTab, (loading || !title.trim() || !type) && styles.dimmed]}>
          <Text style={styles.activeLabel}>{loading ? "Waiting…" : "Create in Jira"}</Text>
        </Pressable>
      </View>
    </View> : <Pressable accessibilityRole="button" onPress={openForm} style={styles.addIssue}><Text style={styles.activeLabel}>＋ Add task</Text></Pressable>}
    {!!notice && <Text accessibilityRole="alert" style={styles.meta}>{notice}</Text>}
  </View>;
}

export function JiraProject({ call, projectId, title, onBack }) {
  const [board, setBoard] = useState(null);
  const [detail, setDetail] = useState(null);
  const [selection, setSelection] = useState(null);
  const [problem, setProblem] = useState("");
  const [loading, setLoading] = useState(false);
  const active = useRef(false);
  const pending = useRef(false);
  const detailRequest = useRef(0);

  async function load() {
    if (!active.current || pending.current || AppState.currentState !== "active") return;
    pending.current = true;
    setLoading(true);
    try {
      const result = await call("jira.read", { projectId });
      if (active.current) {
        setBoard(result);
        setProblem(result.error || "");
      }
    } catch (error) {
      if (active.current) setProblem(error.message);
    } finally {
      pending.current = false;
      if (active.current) setLoading(false);
    }
  }

  useEffect(() => {
    active.current = true;
    load();
    const refresh = AppState.addEventListener("change", next => { if (next === "active") load(); });
    const timer = setInterval(load, 5000);
    return () => {
      active.current = false;
      clearInterval(timer);
      refresh.remove();
    };
  }, [projectId]);

  async function open(id, key) {
    const requestId = ++detailRequest.current;
    setDetail({ key });
    try {
      const result = await call("jira.read", { projectId, id, key });
      if (active.current && requestId === detailRequest.current) setDetail(result);
    } catch (error) {
      if (active.current && requestId === detailRequest.current) setDetail({ key, error: error.message });
    }
  }

  const columns = board?.columns || [];
  const selected = columns.find(column => column.key === selection) || columns.find(column => column.tasks.length) || columns[0];
  const close = () => {
    if (!detail) return onBack();
    detailRequest.current++;
    setDetail(null);
  };
  const fields = detail?.fields?.filter(([, value]) => value) || [];
  return <SafeAreaView style={styles.page}>
    <View style={styles.header}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={close} style={styles.back}><Text style={styles.backText}>‹</Text></Pressable>
      <View style={styles.headerBody}><Text style={styles.title}>{detail?.key || "Jira board"}</Text><Text numberOfLines={1} style={styles.meta}>{title}</Text></View>
      {!detail && <Pressable accessibilityLabel="Refresh Jira board" onPress={load} style={styles.back}><Text style={styles.backText}>↻</Text></Pressable>}
      {!!detail?.status && <Text style={styles.status}>{detail.status}</Text>}
    </View>
    {detail ? <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.detailTitle}>{detail.title || detail.error || "Loading tasks…"}</Text>
      {!!detail.description && <Text selectable style={styles.description}>{detail.description}</Text>}
      {!!fields.length && <View style={styles.details}>{fields.map(([label, value]) =>
        <View key={label} style={styles.field}><Text style={styles.meta}>{label}</Text><Text style={styles.label}>{String(value)}</Text></View>)}</View>}
    </ScrollView> : <>
      {!!columns.length && <View><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
        {columns.map(column => <Pressable key={column.key} accessibilityRole="button" accessibilityState={{ selected: selected?.key === column.key }} onPress={() => setSelection(column.key)}
          style={[styles.tab, selected?.key === column.key && styles.activeTab]}>
          <Text style={[styles.tabLabel, selected?.key === column.key && styles.activeLabel]}>{column.label}</Text>
          <Text style={styles.count}>{column.tasks.length}</Text>
        </Pressable>)}
      </ScrollView></View>}
      {!!problem && <Text accessibilityRole="alert" style={styles.problem}>{problem}{columns.length ? " · Showing the last synced tasks." : ""}</Text>}
      <FlatList data={selected?.tasks || []} keyExtractor={item => item.key} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"
        ListFooterComponent={selected?.createColumn ? <CreateIssue key={selected.key} call={call} projectId={projectId} column={selected} onSaved={load}/> : null}
        refreshControl={<RefreshControl refreshing={loading && !board} onRefresh={load} tintColor={C.muted}/>}
        ListEmptyComponent={<Text style={styles.meta}>{selected ? "No tasks in this column." : board?.connected ? "No tasks yet." : board ? "Jira is not connected for this project." : "Loading Jira…"}</Text>}
        renderItem={({ item }) => <Pressable accessibilityRole="button" style={styles.ticket} onPress={() => open(selected.id, item.key)}>
          <View style={styles.ticketBody}><Text style={styles.issueKey}>{item.key}</Text><Text style={styles.label} numberOfLines={2}>{item.title?.startsWith(item.key + " · ") ? item.title.slice(item.key.length + 3) : item.title}</Text></View>
          {!!item.assignee && <Text accessibilityLabel={item.assignee} style={styles.avatar}>{item.assignee.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase()}</Text>}
          <Text style={styles.chevron}>›</Text>
        </Pressable>}/>
    </>}
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: "row", alignItems: "center", padding: 14, gap: 12 },
  headerBody: { flex: 1, gap: 2 },
  back: { width: 41, height: 41, borderRadius: 14, backgroundColor: C.surface, alignItems: "center", justifyContent: "center" },
  backText: { color: C.text, fontSize: 23 },
  title: { color: C.text, fontSize: 19, fontWeight: "700" },
  detailTitle: { color: C.text, fontSize: 23, fontWeight: "700" },
  description: { color: C.text, fontSize: 15, lineHeight: 23 },
  label: { color: C.text, fontSize: 15, lineHeight: 21 },
  meta: { color: C.muted, fontSize: 13 },
  tabs: { gap: 8, paddingHorizontal: 14, paddingBottom: 10 },
  tab: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 11, paddingVertical: 8, borderRadius: 11, borderWidth: 1, borderColor: C.line },
  activeTab: { borderColor: "#52699b", backgroundColor: "#27334c" },
  tabLabel: { color: C.muted, fontSize: 13, fontWeight: "600" },
  activeLabel: { color: "#dce5ff" },
  count: { color: C.muted, fontSize: 12, fontVariant: ["tabular-nums"] },
  content: { padding: 14, gap: 9, paddingBottom: 28 },
  ticket: { flexDirection: "row", alignItems: "center", gap: 9, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 13, padding: 12 },
  ticketBody: { flex: 1, gap: 3 },
  issueKey: { color: "#a7bfff", fontSize: 11, fontWeight: "700" },
  avatar: { backgroundColor: "#293947", color: "#c2dbea", borderRadius: 13, overflow: "hidden", width: 27, height: 27, lineHeight: 27, textAlign: "center", fontSize: 10, fontWeight: "700" },
  chevron: { color: C.muted, fontSize: 21 },
  status: { color: "#c8d7ff", backgroundColor: "#27334c", borderRadius: 10, overflow: "hidden", padding: 7, fontSize: 12 },
  problem: { color: C.danger, marginHorizontal: 14, marginTop: 2, fontSize: 13 },
  details: { backgroundColor: C.surface, borderRadius: 13, padding: 12, gap: 12 },
  field: { gap: 3 },
  createFooter: { gap: 8, marginTop: 5 },
  addIssue: { padding: 13, alignItems: "center", borderWidth: 1, borderColor: "#52699b", borderRadius: 12, backgroundColor: C.surface },
  createForm: { padding: 11, gap: 9, borderWidth: 1, borderColor: "#52699b", borderRadius: 12, backgroundColor: C.surface },
  createInput: { color: C.text, fontSize: 15, minHeight: 40, paddingHorizontal: 7 },
  createActions: { flexDirection: "row", justifyContent: "flex-end", gap: 7 },
  typeList: { gap: 6 },
  dimmed: { opacity: .45 },
});
