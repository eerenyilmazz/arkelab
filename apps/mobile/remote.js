import { StatusBar } from "expo-status-bar";
import * as ScreenOrientation from "expo-screen-orientation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Animated, Image, PanResponder, Pressable, SafeAreaView, StyleSheet, Text, TextInput, View } from "react-native";
import { importTailnetIdentity, logoutTailnet, startTailnet, tailnetAvailable, tailnetFetch, tailnetStatus } from "./modules/arkelab-tailnet";
import { clampView, cover, fit, follow, fromScreen, moveCursor, toScreen, zoomAt } from "./remote-math";
import { C } from "./theme";

// Tailnet addresses (plain HTTP) go through the app's own node; a Funnel address (HTTPS) and builds without the
// node use the phone's ordinary network.
export const send = (url, init) => (tailnetAvailable && url.startsWith("http://") ? tailnetFetch : fetch)(url, init);
export const needsNetwork = (endpoint) => tailnetAvailable && String(endpoint || "").startsWith("http://");
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The app's own network node. The desktop signs it in and hands it over in the pairing QR code (join), so
// the phone never shows a login. name is the node's name on the tailnet, chosen by the desktop.
export function useNetwork(name) {
  const [net, setNet] = useState(tailnetAvailable ? { state: "Starting" } : { state: "Running" }), [attempt, setAttempt] = useState(0);
  const ready = net.state === "Running";
  useEffect(() => {
    if (!tailnetAvailable) return;
    let alive = true, timer;
    const poll = async () => {
      try { const status = await tailnetStatus(); if (alive) setNet(status); } catch {}
      if (alive) timer = setTimeout(poll, ready ? 8000 : 1500);
    };
    startTailnet(name || "arkelab-phone").then((status) => alive && setNet(status)).catch((error) => alive && setNet({ state: "Error", error: error.message })).finally(poll);
    return () => { alive = false; clearTimeout(timer); };
  }, [attempt, ready, name]);
  // Joins the tailnet with what the QR code carries (a one-time key, or a node the desktop signed in) and
  // waits until the node is on it.
  const join = async ({ authKey, net: packed, netName }) => {
    if (!tailnetAvailable) return;
    if (!authKey && !packed) throw Error("This QR code is from an older ArkeLab version; update ArkeLab on the computer and create a new code.");
    let status;
    if (authKey) status = await startTailnet(netName || "arkelab-phone", authKey);
    else {
      await importTailnetIdentity(packed);
      status = await startTailnet(netName || "arkelab-phone");
    }
    for (const end = Date.now() + 90000; status.state !== "Running" && Date.now() < end; status = await tailnetStatus()) {
      if (status.state === "NeedsLogin" && Date.now() > end - 75000) throw Error("The network record in this QR code was not accepted; create a new code on the computer.");
      await wait(700);
    }
    setNet(status);
    if (status.state !== "Running") throw Error("Could not connect to the network (" + (status.error || status.state || "timeout") + "). Check your internet connection and scan again.");
  };
  const forget = async () => { if (tailnetAvailable) await logoutTailnet(); setNet({ state: "NoIdentity" }); };
  return { net, ready, join, forget, retry: () => setAttempt((n) => n + 1) };
}

// Shown instead of the app while a paired phone's network is not up yet.
export function NetworkGate({ network, onPairAgain }) {
  const { net } = network;
  return <SafeAreaView style={styles.gate}><StatusBar style="light"/>
    <View style={styles.gateIcon}><NetMark/></View>
    {net.state === "NeedsLogin" || net.state === "NoIdentity" ? <>
      <Text style={styles.gateTitle}>Pair again</Text>
      <Text style={styles.gateText}>This phone's network record has expired or was removed. On the computer, create a new QR code with ArkeLab → Connections → Mobile → Add phone and scan it.</Text>
      <Pressable onPress={onPairAgain} style={styles.gateButton}><Text style={styles.gateButtonText}>Scan the QR code</Text></Pressable>
    </> : net.state === "Error" ? <>
      <Text style={styles.gateTitle}>Could not connect</Text>
      <Text style={styles.gateText}>{net.error || "Unknown error"}</Text>
      <Pressable onPress={network.retry} style={styles.gateButton}><Text style={styles.gateButtonText}>Try again</Text></Pressable>
    </> : <>
      <ActivityIndicator color={C.accent}/>
      <Text style={styles.gateText}>Setting up a secure connection…</Text>
    </>}
  </SafeAreaView>;
}

// Two linked nodes: the network mark on the sign-in screen.
const NetMark = () => <View style={styles.netMark}><View style={styles.netDot}/><View style={styles.netLine}/><View style={styles.netDot}/></View>;

// A small monitor: the button that opens the computer's screen.
export const ScreenMark = ({ color = C.text }) => <View style={styles.screenMark}><View style={[styles.monitor, { borderColor: color }]}/><View style={[styles.stand, { backgroundColor: color }]}/></View>;

const SHORTCUTS = [["Copy", "c", ["command"]], ["Paste", "v", ["command"]], ["Undo", "z", ["command"]], ["Select all", "a", ["command"]], ["Save", "s", ["command"]], ["Close tab", "w", ["command"]], ["Esc", "escape", []], ["Tab", "tab", []]];

// The computer's main screen, sideways and full-size. Tap clicks, hold right-clicks, drag drags; two fingers
// scroll, or pinch to zoom and then move the zoomed picture.
export function DesktopScreen({ call, onBack }) {
  const [frames, setFrames] = useState([]), [problem, setProblem] = useState(null), [box, setBox] = useState(null), [zoomed, setZoomed] = useState(false);
  const geometry = useRef({ box: null, rect: null, view: { scale: 1, x: 0, y: 0 }, offset: { x: 0, y: 0 } });
  // Zoom, offset and the pointer are animated values: a moving finger changes them without redrawing the screen.
  const motion = useRef({ x: new Animated.Value(0), y: new Animated.Value(0), scale: new Animated.Value(1), px: new Animated.Value(-99), py: new Animated.Value(-99) }).current;
  const frame = frames.at(-1);
  const rect = box && frame ? fit(box, frame) : null;
  geometry.current.box = box;
  geometry.current.rect = rect;
  const area = useRef(null), keys = useRef(null);

  useEffect(() => {
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(() => {});
    return () => { ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {}); };
  }, []);
  // The next picture is asked for as soon as the last one arrives; an unchanged screen costs a few bytes.
  useEffect(() => {
    let alive = true, since = null;
    (async () => {
      while (alive) {
        try {
          const shot = await call("screen.frame", { width: 1600, quality: 55, since });
          if (!alive) break;
          since = shot.hash;
          setProblem(null);
          if (shot.image) setFrames((list) => [...list.slice(-1), { uri: "data:image/jpeg;base64," + shot.image, width: shot.width, height: shot.height, key: shot.hash }]);
          else await wait(120);
        } catch (error) {
          if (!alive) break;
          setProblem(error.message);
          await wait(2000);
        }
      }
    })();
    return () => { alive = false; };
  }, []);

  // Input goes out in order; a burst of moves or scrolls is merged into the one still waiting to be sent.
  const queue = useRef(Promise.resolve()), waiting = useRef({});
  const input = (event) => {
    const merge = event.type === "move" || event.type === "scroll" ? event.type : null;
    const pending = merge && waiting.current[merge];
    if (pending) {
      Object.assign(pending, merge === "scroll" ? { dx: pending.dx + event.dx, dy: pending.dy + event.dy } : { x: event.x, y: event.y });
      return;
    }
    if (merge) waiting.current[merge] = event;
    queue.current = queue.current.then(() => { if (merge) delete waiting.current[merge]; return call("screen.input", event); }).catch((error) => setProblem(error.message));
  };

  // Mouse (default): a pointer moved like a trackpad, the finger never covers what it clicks. Touch: the
  // touched spot is clicked. Locked: full screen, no zoom, every touch is a mouse action.
  const [mode, setMode] = useState("mouse"), [locked, setLocked] = useState(true);
  const state = useRef({ mode, locked, cursor: { x: 0.5, y: 0.5 }, lastTap: 0, zoomed: false });
  state.current.mode = mode;
  state.current.locked = locked;
  const placePointer = () => {
    const { box: area, rect: picture, view: shown } = geometry.current;
    if (!area || !picture) return;
    const spot = fromScreen(state.current.cursor, area, picture, shown);
    motion.px.setValue(spot.x);
    motion.py.setValue(spot.y);
  };
  const setView = (next) => {
    geometry.current.view = next;
    motion.x.setValue(next.x);
    motion.y.setValue(next.y);
    motion.scale.setValue(next.scale);
    const now = next.scale > 1.01 && !state.current.locked;
    if (now !== state.current.zoomed) { state.current.zoomed = now; setZoomed(now); }
    placePointer();
  };
  // Locked Mouse covers the whole phone screen and follows the pointer; otherwise the whole picture shows.
  const settle = () => {
    const { box: area, rect: picture } = geometry.current;
    if (!area || !picture) return;
    setView(state.current.locked && state.current.mode === "mouse" ? follow(state.current.cursor, area, picture, { scale: cover(area, picture), x: 0, y: 0 }) : { scale: 1, x: 0, y: 0 });
  };
  const pointTo = (next) => {
    state.current.cursor = next;
    const { box: area, rect: picture, view: shown } = geometry.current;
    if (area && picture && shown.scale > 1) setView(follow(next, area, picture, shown));
    else placePointer();
  };
  useEffect(settle, [rect?.width, rect?.height, box?.width, box?.height, locked, mode]);

  const responder = useMemo(() => {
    let gesture = null;
    const touches = (event) => event.nativeEvent.touches.map((t) => ({ x: t.pageX - geometry.current.offset.x, y: t.pageY - geometry.current.offset.y }));
    const at = (point) => (geometry.current.rect ? toScreen(point, geometry.current.box, geometry.current.rect, geometry.current.view) : null);
    const mouse = () => state.current.mode === "mouse";
    // Where a click lands: the pointer in Mouse, the touched spot in Touch.
    const target = (point) => (mouse() ? state.current.cursor : at(point));
    const finish = () => {
      if (!gesture) return;
      clearTimeout(gesture.hold);
      const quick = Date.now() - gesture.at < 300;
      if (gesture.mode === "two") {
        // A quick two-finger tap is a right click.
        const point = !gesture.moved && quick && target(gesture.mid);
        if (point) input({ type: "click", ...point, button: "right" });
      } else if (gesture.mode === "drag") input({ type: "up", ...(target(gesture.last) || gesture.downAt) });
      else if (gesture.mode === "tap" || (gesture.mode === "pad" && !gesture.moved)) {
        const point = target(gesture.last);
        // A second tap right after the first is a double click.
        const double = Date.now() - state.current.lastTap < 350;
        if (point) input({ type: "click", ...point, double });
        state.current.lastTap = double ? 0 : Date.now();
      }
      gesture = null;
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (event) => {
        const [first] = touches(event);
        // Mouse: tap, then touch again and move, drags (like a trackpad's tap-and-drag).
        const armed = mouse() && Date.now() - state.current.lastTap < 350;
        gesture = { mode: mouse() ? "pad" : "tap", start: first, last: first, at: Date.now(), moved: false, armed };
        // Holding still is a right click.
        gesture.hold = setTimeout(() => {
          const point = gesture && !gesture.moved && ["tap", "pad"].includes(gesture.mode) && target(gesture.start);
          if (point) { gesture.mode = "done"; input({ type: "click", ...point, button: "right" }); }
        }, 550);
      },
      onPanResponderMove: (event) => {
        if (!gesture) return;
        const points = touches(event);
        if (points.length >= 2) {
          const [a, b] = points, mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, distance = Math.hypot(a.x - b.x, a.y - b.y);
          if (gesture.mode !== "two") {
            clearTimeout(gesture.hold);
            if (gesture.mode === "drag") input({ type: "up", ...(target(gesture.last) || gesture.downAt) });
            gesture = { mode: "two", distance, mid, last: mid, view: geometry.current.view, pinch: false, at: gesture.at, moved: false };
            return;
          }
          const { box: area, rect: picture } = geometry.current;
          if (!picture) return;
          if (Math.hypot(mid.x - gesture.mid.x, mid.y - gesture.mid.y) > 6 || Math.abs(distance - gesture.distance) > 10) gesture.moved = true;
          const factor = distance / gesture.distance;
          if (!state.current.locked && (gesture.pinch || Math.abs(factor - 1) > 0.08)) {
            gesture.pinch = true;
            setView(zoomAt(gesture.view, gesture.mid, factor, { x: mid.x - gesture.mid.x, y: mid.y - gesture.mid.y }, area, picture));
          } else if (!state.current.locked && gesture.view.scale > 1) {
            setView(clampView({ ...gesture.view, x: gesture.view.x + mid.x - gesture.mid.x, y: gesture.view.y + mid.y - gesture.mid.y }, area, picture));
          } else {
            const point = target(gesture.mid);
            if (point) input({ type: "scroll", ...point, dx: Math.round(mid.x - gesture.last.x), dy: Math.round(mid.y - gesture.last.y) });
          }
          gesture.last = mid;
          return;
        }
        if (gesture.mode === "two" || gesture.mode === "done") return;
        const [point] = points;
        const previous = gesture.last;
        gesture.last = point;
        if (!gesture.moved && Math.hypot(point.x - gesture.start.x, point.y - gesture.start.y) > 6) { gesture.moved = true; clearTimeout(gesture.hold); }
        if (!gesture.moved) return;
        if (gesture.mode === "pad" || (gesture.mode === "drag" && mouse())) {
          const { rect: picture, view: shown } = geometry.current;
          if (!picture) return;
          const next = moveCursor(state.current.cursor, { x: point.x - previous.x, y: point.y - previous.y }, picture, shown);
          pointTo(next);
          if (gesture.mode === "pad" && gesture.armed) { gesture.mode = "drag"; gesture.downAt = next; input({ type: "down", ...next }); return; }
          input({ type: "move", ...next });
          return;
        }
        if (gesture.mode === "tap") {
          const from = at(gesture.start);
          if (!from) { gesture.mode = "done"; return; }
          gesture.mode = "drag";
          gesture.downAt = from;
          input({ type: "down", ...from });
        }
        if (gesture.mode === "drag") { const to = at(point); if (to) input({ type: "move", ...to }); }
      },
      onPanResponderRelease: finish,
      onPanResponderTerminate: finish,
    });
  }, []);

  const shortcuts = () => Alert.alert("Shortcut", null, [...SHORTCUTS.map(([label, key, modifiers]) => ({ text: label, onPress: () => input({ type: "key", key, modifiers }) })), { text: "Cancel", style: "cancel" }]);
  const lock = () => setLocked(true);
  return <View style={styles.desk}>
    <StatusBar hidden/>
    <View ref={area} style={styles.area} onLayout={(event) => {
      setBox({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height });
      area.current?.measureInWindow((x, y) => { geometry.current.offset = { x, y }; });
    }}>
      {rect && <Animated.View style={[styles.picture, { left: rect.x, top: rect.y, width: rect.width, height: rect.height, transform: [{ translateX: motion.x }, { translateY: motion.y }, { scale: motion.scale }] }]}>
        {/* The previous picture stays underneath until the new one has decoded, so the screen never blinks. */}
        {frames.map((item) => <Image key={item.key} source={{ uri: item.uri }} style={StyleSheet.absoluteFill} fadeDuration={0}/>)}
      </Animated.View>}
      {mode === "mouse" && rect && <Animated.View pointerEvents="none" style={[styles.pointer, { transform: [{ translateX: motion.px }, { translateY: motion.py }] }]}><Pointer/></Animated.View>}
      <View style={StyleSheet.absoluteFill} {...responder.panHandlers}/>
      {!frame && !problem && <View style={styles.waiting} pointerEvents="none"><ActivityIndicator color={C.accent}/><Text style={styles.waitingText}>Waiting for the screen…</Text></View>}
      {problem && <View style={styles.problem} pointerEvents="none"><Text style={styles.problemText}>{problem}</Text></View>}
    </View>
    {locked
      ? <SafeAreaView style={styles.handleArea} pointerEvents="box-none"><Pressable onPress={() => setLocked(false)} hitSlop={12} style={styles.handle} accessibilityLabel="Tools">{[0, 1, 2].map((dot) => <View key={dot} style={styles.handleDot}/>)}</Pressable></SafeAreaView>
      : <SafeAreaView style={styles.tools} pointerEvents="box-none">
          <Tool onPress={onBack} label="‹"/>
          <Tool onPress={() => keys.current?.focus()} label="⌨"/>
          <Tool onPress={shortcuts} label="⌘"/>
          <Tool onPress={() => setMode(mode === "mouse" ? "touch" : "mouse")} label={mode === "mouse" ? "Mouse" : "Dokun"} small/>
          {zoomed && <Tool onPress={settle} label="1×"/>}
          <Tool onPress={lock} label="Lock" small/>
        </SafeAreaView>}
    <TextInput ref={keys} value="" onChangeText={(text) => text && input({ type: "text", text })} onKeyPress={({ nativeEvent }) => nativeEvent.key === "Backspace" && input({ type: "key", key: "backspace" })} onSubmitEditing={() => input({ type: "key", key: "enter" })} blurOnSubmit={false} autoCorrect={false} autoCapitalize="none" spellCheck={false} keyboardAppearance="dark" style={styles.hidden}/>
  </View>;
}


// The mouse pointer: an orange arrow with a white edge, its tip on the pointer's spot.
const Pointer = () => <View style={styles.pointerTip}><View style={[styles.arrow, styles.arrowEdge]}/><View style={[styles.arrow, styles.arrowFill]}/></View>;

const Tool = ({ label, onPress, small }) => <Pressable onPress={onPress} hitSlop={6} style={[styles.tool, small && styles.toolWide]}><Text style={[styles.toolText, small && styles.toolSmall]}>{label}</Text></Pressable>;

const styles = StyleSheet.create({
  gate: { flex: 1, backgroundColor: C.bg, alignItems: "center", justifyContent: "center", padding: 28, gap: 14 },
  gateIcon: { width: 76, height: 76, borderRadius: 22, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center", marginBottom: 6 },
  gateTitle: { color: C.text, fontSize: 26, fontWeight: "700", letterSpacing: -0.5 }, gateText: { color: C.muted, fontSize: 15, lineHeight: 22, textAlign: "center" },
  gateButton: { alignSelf: "stretch", minHeight: 52, borderRadius: 26, backgroundColor: C.accent, alignItems: "center", justifyContent: "center", marginTop: 8 }, gateButtonText: { color: "#241a12", fontSize: 16, fontWeight: "700" },

  netMark: { flexDirection: "row", alignItems: "center" }, netDot: { width: 16, height: 16, borderRadius: 8, borderWidth: 3, borderColor: C.accent }, netLine: { width: 18, height: 3, backgroundColor: C.accent },
  screenMark: { alignItems: "center" }, monitor: { width: 20, height: 14, borderRadius: 3, borderWidth: 2 }, stand: { width: 8, height: 2, borderRadius: 1, marginTop: 2 },
  desk: { flex: 1, backgroundColor: "#000" },
  tools: { position: "absolute", left: 10, top: 0, bottom: 0, alignItems: "center", justifyContent: "center", gap: 10 },
  toolWide: { width: 56 }, toolSmall: { fontSize: 12 },
  handleArea: { position: "absolute", left: 0, top: 0 },
  handle: { margin: 10, width: 38, height: 38, borderRadius: 19, backgroundColor: "#1b1a18d9", borderWidth: 1, borderColor: C.line, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 3 },
  handleDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: C.text },
  pointer: { position: "absolute", left: 0, top: 0, width: 0, height: 0 },
  // Triangles drawn tip-up, then leaned left around the tip like a mouse arrow.
  pointerTip: { position: "absolute", left: 0, top: 0, transform: [{ rotate: "-24deg" }], transformOrigin: "0px 0px" },
  arrow: { position: "absolute", width: 0, height: 0, borderStyle: "solid", borderLeftColor: "transparent", borderRightColor: "transparent" },
  arrowEdge: { left: -11, top: -3, borderLeftWidth: 11, borderRightWidth: 11, borderBottomWidth: 28, borderBottomColor: "#fff" },
  arrowFill: { left: -8, top: 1, borderLeftWidth: 8, borderRightWidth: 8, borderBottomWidth: 21, borderBottomColor: "#ff7a2f" },
  tool: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center" }, toolText: { color: C.text, fontSize: 17, fontWeight: "600" },
  area: { flex: 1, overflow: "hidden" }, picture: { position: "absolute", backgroundColor: "#000" },
  waiting: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center", gap: 10 }, waitingText: { color: C.muted, fontSize: 14 },
  problem: { position: "absolute", left: 16, right: 16, top: 12, borderRadius: 14, padding: 12, backgroundColor: "#2a2220ee" }, problemText: { color: C.text, fontSize: 13, lineHeight: 19, textAlign: "center" },
  hidden: { position: "absolute", width: 1, height: 1, opacity: 0, left: -10, top: -10 },
});
