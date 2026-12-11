// arkelab-net is ArkeLab Desktop's own Tailscale node. It joins the user's tailnet without the Tailscale
// app and forwards the tailnet's port 80 to ArkeLab's mobile endpoint on this computer's loopback.
//
// stdout: one JSON line per state change. stdin: "logout" signs the node out; EOF stops it.
//
// -enroll makes a phone's node instead: it signs in (the link is opened on this computer, where the user
// is already signed in), then prints the node's state, compressed, for the pairing QR code. The phone
// starts from that state and never needs a login or the Tailscale app. -logout removes such a node again.
package main

import (
	"bufio"
	"bytes"
	"compress/flate"
	"context"
	"encoding/base64"
	"encoding/json"
	"flag"
	"log"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"tailscale.com/tsnet"
)

type state struct {
	State   string `json:"state"`
	AuthURL string `json:"authURL,omitempty"`
	DNSName string `json:"dnsName,omitempty"`
	IP      string `json:"ip,omitempty"`
	Error   string `json:"error,omitempty"`
	// Identity is the enrolled node's state file, raw-deflated and base64 encoded.
	Identity string `json:"identity,omitempty"`
}

func main() {
	dir := flag.String("dir", "", "state directory")
	hostname := flag.String("hostname", "arkelab", "node name on the tailnet")
	target := flag.String("target", "", "loopback host:port of the mobile endpoint")
	enroll := flag.Bool("enroll", false, "sign in a node for a phone and print its state")
	logout := flag.Bool("logout", false, "sign out the node in -dir and exit")
	flag.Parse()
	if *dir != "" && *enroll {
		enrollNode(*dir, *hostname)
		return
	}
	if *dir != "" && *logout {
		srv := &tsnet.Server{Dir: *dir, Hostname: *hostname, Logf: func(string, ...any) {}, UserLogf: func(string, ...any) {}}
		if lc, err := srv.LocalClient(); err == nil {
			ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
			lc.Logout(ctx)
			cancel()
		}
		srv.Close()
		return
	}
	if *dir == "" || !strings.HasPrefix(*target, "127.0.0.1:") {
		log.Fatal("-dir and a 127.0.0.1 -target are required")
	}
	out := json.NewEncoder(os.Stdout)
	srv := &tsnet.Server{Dir: *dir, Hostname: *hostname, Logf: func(string, ...any) {}, UserLogf: func(string, ...any) {}}
	defer srv.Close()
	ln, err := srv.Listen("tcp", ":80")
	if err != nil {
		out.Encode(state{State: "Error", Error: err.Error()})
		os.Exit(1)
	}
	upstream, _ := url.Parse("http://" + *target)
	go http.Serve(ln, httputil.NewSingleHostReverseProxy(upstream))
	lc, err := srv.LocalClient()
	if err != nil {
		out.Encode(state{State: "Error", Error: err.Error()})
		os.Exit(1)
	}
	ctx := context.Background()
	commands := make(chan string)
	go func() {
		lines := bufio.NewScanner(os.Stdin)
		for lines.Scan() {
			commands <- strings.TrimSpace(lines.Text())
		}
		close(commands)
	}()
	var last state
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	for {
		select {
		case command, open := <-commands:
			if !open {
				return
			}
			// tsnet asks for a login link on start; after signing out the next link is requested here.
			if command == "logout" && lc.Logout(ctx) == nil {
				lc.StartLoginInteractive(ctx)
			}
		case <-tick.C:
		}
		st, err := lc.Status(ctx)
		if err != nil {
			continue
		}
		now := state{State: st.BackendState, AuthURL: st.AuthURL}
		if st.BackendState == "Running" && st.Self != nil {
			now.AuthURL = ""
			now.DNSName = strings.TrimSuffix(st.Self.DNSName, ".")
			if st.CurrentTailnet != nil && !st.CurrentTailnet.MagicDNSEnabled {
				now.DNSName = ""
			}
			for _, ip := range st.TailscaleIPs {
				if ip.Is4() {
					now.IP = ip.String()
				}
			}
		}
		if now != last {
			out.Encode(now)
			last = now
		}
	}
}

// enrollNode signs in a new node in dir and prints its state once it is running. EOF on stdin cancels.
func enrollNode(dir, hostname string) {
	out := json.NewEncoder(os.Stdout)
	fail := func(err error) {
		out.Encode(state{State: "Error", Error: err.Error()})
		os.Exit(1)
	}
	srv := &tsnet.Server{Dir: dir, Hostname: hostname, Logf: func(string, ...any) {}, UserLogf: func(string, ...any) {}}
	if err := srv.Start(); err != nil {
		fail(err)
	}
	lc, err := srv.LocalClient()
	if err != nil {
		fail(err)
	}
	go func() {
		bufio.NewScanner(os.Stdin).Scan()
		srv.Close()
		os.Exit(0)
	}()
	ctx := context.Background()
	var last state
	for range time.Tick(time.Second) {
		st, err := lc.Status(ctx)
		if err != nil {
			continue
		}
		if st.BackendState == "Running" && st.Self != nil {
			break
		}
		now := state{State: st.BackendState, AuthURL: st.AuthURL}
		if now != last {
			out.Encode(now)
			last = now
		}
	}
	srv.Close()
	raw, err := os.ReadFile(filepath.Join(dir, "tailscaled.state"))
	if err != nil {
		fail(err)
	}
	var packed bytes.Buffer
	w, _ := flate.NewWriter(&packed, flate.BestCompression)
	w.Write(compact(raw))
	w.Close()
	out.Encode(state{State: "Enrolled", Identity: base64.StdEncoding.EncodeToString(packed.Bytes())})
}

// compact drops zero-valued fields from the JSON records in a state file; they read back as the same zero
// values, and the smaller state keeps the pairing QR code easy to scan.
func compact(raw []byte) []byte {
	var file map[string][]byte
	if json.Unmarshal(raw, &file) != nil {
		return raw
	}
	for key, value := range file {
		var record any
		if json.Unmarshal(value, &record) != nil {
			continue
		}
		if _, ok := record.(map[string]any); !ok {
			continue
		}
		if small, err := json.Marshal(prune(record)); err == nil {
			file[key] = small
		}
	}
	out, err := json.Marshal(file)
	if err != nil {
		return raw
	}
	return out
}

func prune(value any) any {
	switch v := value.(type) {
	case map[string]any:
		for key, item := range v {
			item = prune(item)
			switch x := item.(type) {
			case nil:
				delete(v, key)
			case bool:
				if !x {
					delete(v, key)
				}
			case string:
				if x == "" {
					delete(v, key)
				}
			case float64:
				if x == 0 {
					delete(v, key)
				}
			case []any:
				if len(x) == 0 {
					delete(v, key)
				}
			case map[string]any:
				if len(x) == 0 {
					delete(v, key)
				}
			default:
				v[key] = item
			}
		}
		return v
	case []any:
		for i := range v {
			v[i] = prune(v[i])
		}
	}
	return value
}
