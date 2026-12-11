import { useEffect, useState } from "react";
import { Alert, Image, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { C } from "./theme";

export function GithubAccount({ call, allowed, onBack, disconnect, device, Button }) {
  const [identity, setIdentity] = useState(null);
  const [catalog, setCatalog] = useState(null);
  const [organization, setOrganization] = useState("");
  const [repo, setRepo] = useState(null);
  const [team, setTeam] = useState(null);
  const [login, setLogin] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const request = (action, values = {}) => call("github.manage", { action, ...values });
  useEffect(() => {
    let alive = true;
    if (allowed) request("status").then(async data => {
      if (!alive) return;
      setIdentity(data);
      if (data.connected && data.loginState !== "waiting") {
        const next = await request("catalog");
        if (alive) setCatalog(next);
      }
    }).catch(error => { if (alive) setNotice(error.message); });
    return () => { alive = false; };
  }, [allowed]);
  const waiting = identity?.loginState === "waiting";
  useEffect(() => {
    if (!allowed || !waiting) return;
    let alive = true;
    let timer;
    const poll = async () => {
      try {
        const next = await request("status");
        if (!alive) return;
        if (next.loginState === "waiting") { timer = setTimeout(poll, 1500); return; }
        if (next.loginState === "verified") {
          try {
            const repos = await request("catalog");
            if (alive) setCatalog(repos);
          } catch (error) { if (alive) setNotice(error.message); }
        }
        if (alive) setIdentity(next);
      } catch (error) {
        if (alive) { setNotice(error.message); timer = setTimeout(poll, 2000); }
      }
    };
    timer = setTimeout(poll, 1500);
    return () => { alive = false; clearTimeout(timer); };
  }, [allowed, waiting]);
  const run = async (action, args = {}, done) => {
    setBusy(true);
    setNotice("");
    try { const data = await request(action, args); await done?.(data); }
    catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  };
  const load = data => setCatalog(data);
  const refresh = async () => {
    const next = await request("catalog");
    load(next);
    if (repo) setRepo(next.repositories.find(item => item.id === repo.id) || null);
  };
  const changeTeam = (action, values) => run(action, { projectId: repo.projectId, ...values }, async () => {
    setLogin("");
    setTeam(await request("team", { projectId: repo.projectId }));
  });
  const confirm = (label, action) => Alert.alert(label, null, [
    { text: "Cancel", style: "cancel" }, { text: "Remove", style: "destructive", onPress: action },
  ]);

  return <SafeAreaView style={styles.safe}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
      <View style={styles.header}><Pressable accessibilityLabel="Back" style={styles.back} onPress={repo ? () => { setRepo(null); setTeam(null); } : onBack}><Text style={styles.backText}>‹</Text></Pressable><Text style={styles.title}>{repo?.name || "My account"}</Text></View>
      {!repo && <View style={styles.profile}>
        {identity?.avatarUrl ? <Image source={{ uri: identity.avatarUrl }} style={styles.avatar}/> : <View style={[styles.avatar, styles.initials]}><Text style={styles.initial}>{(identity?.login || device?.name || "A").slice(0, 1).toUpperCase()}</Text></View>}
        <View style={styles.body}><Text style={styles.profileName}>{identity?.login ? "@" + identity.login : device?.name || "ArkeLab"}</Text><Text style={styles.meta}>{identity?.connected ? "GitHub connected" : "Phone paired"}</Text></View>
        <View style={styles.dot}/>
      </View>}
      {!allowed ? <Text style={styles.text}>Turn on GitHub management for this phone in Connections → Mobile on the desktop.</Text> : repo ? <>
        <Text style={styles.text}>{repo.visibility}</Text>
        {repo.projectId ? <>
          {repo.admin && repo.visibility !== "private" && <Button disabled={busy} onPress={() => Alert.alert("Make the GitHub repository private", "Organization policies apply.", [
            { text: "Cancel", style: "cancel" },
            { text: "Make private", onPress: () => run("makePrivate", { projectId: repo.projectId }, refresh) },
          ])}>Make the GitHub repository private</Button>}
          <Button disabled={busy} onPress={() => run("setSync", { projectId: repo.projectId, enabled: !repo.sync }, refresh)}>
            {repo.sync ? "Turn off sync" : "Turn on sync"}
          </Button>
          <Button disabled={busy || !repo.sync} onPress={() => run("sync", { projectId: repo.projectId }, () => setNotice("GitHub branches updated."))}>Get from GitHub</Button>
          {repo.admin && repo.visibility === "private" && <Button disabled={busy} onPress={() => run("team", { projectId: repo.projectId }, setTeam)}>Repository team</Button>}
          {team && <>
            <Text style={styles.text}>Organization and team permissions are managed on GitHub.</Text>
            {team.members.map(member => <View key={member.login} style={styles.row}>
              <Text style={styles.text}>{member.login} · {member.role}</Text>
              {!["admin", "owner"].includes(member.role) && <Button disabled={busy} onPress={() => confirm(member.login + " direct access", () => changeTeam("remove", { login: member.login }))}>Remove</Button>}
            </View>)}
            {team.invitations.map(invite => <View key={invite.id} style={styles.row}>
              <Text style={styles.text}>{invite.login || invite.id} · Invitation pending</Text>
              <Button disabled={busy} onPress={() => changeTeam("cancelInvite", { inviteId: invite.id })}>Cancel</Button>
            </View>)}
            <TextInput style={styles.input} placeholder="GitHub username" placeholderTextColor={C.muted} value={login}
              autoCapitalize="none" autoCorrect={false} onChangeText={setLogin} />
            {team.organization && <Button disabled={busy || !login.trim()} onPress={() => changeTeam("invite", { login: login.trim(), role: "pull" })}>Invite with read permission</Button>}
            <Button disabled={busy || !login.trim()} onPress={() => changeTeam("invite", { login: login.trim(), role: "push" })}>Invite with write permission</Button>
          </>}
        </> : <Button disabled={busy} onPress={() => run("import", { repo: repo.name }, refresh)}>Link the project</Button>}
      </> : <>
        <Text style={styles.section}>GitHub</Text>
        {waiting ? <>
          <Text style={styles.text}>Complete the GitHub approval in the desktop browser.</Text>
          <Button onPress={() => run("cancelLogin", {}, setIdentity)}>Cancel</Button>
        </> : <Button disabled={busy} onPress={() => run("connect", {}, data => { setIdentity(data); setCatalog(null); })}>
          {identity?.connected ? "Reconnect in browser" : "Connect with GitHub in the browser"}
        </Button>}
        {!!identity?.loginError && <Text accessibilityRole="alert" style={styles.text}>{identity.loginError}</Text>}
        {identity?.connected && !waiting && <>
          <Button disabled={busy} onPress={() => run("catalog", {}, load)}>Refresh repositories</Button>
          <Button disabled={busy} onPress={() => confirm("GitHub connection", () => run("disconnect", {}, data => { setIdentity(data); setCatalog(null); }))}>Disconnect GitHub account</Button>
        </>}
        {catalog && <>
          <Text style={styles.section}>Repositories</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            <Button tone={!organization ? "primary" : "quiet"} onPress={() => setOrganization("")}>All</Button>
            {catalog.organizations.map(name => <Button key={name} tone={name === organization ? "primary" : "quiet"} onPress={() => setOrganization(name)}>{name}</Button>)}
          </ScrollView>
          <View style={styles.repositories}>{catalog.repositories.filter(item => !organization || item.owner === organization).map(item =>
            <Pressable key={item.id} style={styles.repository} onPress={() => setRepo(item)}>
              <View style={styles.body}><Text style={styles.text} numberOfLines={1}>{item.name}</Text><Text style={styles.meta}>{item.visibility === "private" ? "Private" : item.visibility === "public" ? "Public" : item.visibility}{item.projectId ? " · Connected" : ""}</Text></View><Text style={styles.chevron}>›</Text>
            </Pressable>)}</View>
        </>}
      </>}
      {!!notice && <Text accessibilityRole="alert" style={styles.text}>{notice}</Text>}
      {!repo && <Button tone="danger" onPress={disconnect}>Remove phone pairing</Button>}
    </ScrollView>
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  content: { padding: 18, gap: 12 },
  row: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 },
  header: { flexDirection: "row", alignItems: "center", gap: 10 },
  back: { width: 40, height: 40, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: C.surface },
  backText: { color: C.text, fontSize: 24 },
  title: { color: C.text, fontWeight: "700", fontSize: 23, flex: 1 },
  profile: { flexDirection: "row", alignItems: "center", gap: 13, backgroundColor: C.surface, borderRadius: 18, borderWidth: 1, borderColor: C.line, padding: 15 },
  avatar: { width: 48, height: 48, borderRadius: 15 },
  initials: { backgroundColor: "#3d332c", justifyContent: "center", alignItems: "center" },
  initial: { color: C.accent, fontSize: 22, fontWeight: "700" },
  body: { flex: 1, gap: 3 },
  profileName: { color: C.text, fontSize: 17, fontWeight: "700" },
  meta: { color: C.muted, fontSize: 12 },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: C.positive },
  section: { color: C.text, fontSize: 15, fontWeight: "700", marginTop: 7 },
  repositories: { backgroundColor: C.surface, borderRadius: 13, borderWidth: 1, borderColor: C.line },
  repository: { padding: 11, flexDirection: "row", alignItems: "center", gap: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  chevron: { color: C.muted, fontSize: 20 },
  text: { color: C.text, fontSize: 14 },
  input: { borderWidth: 1, borderColor: C.muted, borderRadius: 8, color: C.text, padding: 10 },
});
