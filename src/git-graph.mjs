// Lane layout for a GitKraken-style commit graph. Commits arrive newest first (git log --topo-order).
// Each lane remembers the commit it is waiting for; a commit takes the leftmost lane waiting for it,
// its first parent inherits that lane and further parents (merges) get the next free lane.
export const maxLanes = 12;

export function layoutGraph(commits = []) {
  const lanes = [];
  const rows = [];
  const freeLane = () => {
    const index = lanes.indexOf(null);
    return index >= 0 ? index : lanes.length;
  };
  commits.forEach((commit, index) => {
    const waiting = lanes.flatMap((hash, lane) => (hash === commit.hash ? [lane] : []));
    const lane = waiting.length ? waiting[0] : freeLane();
    for (const other of waiting.slice(1)) lanes[other] = null;
    const [first, ...rest] = commit.parents || [];
    lanes[lane] = first || null;
    for (const parent of rest) if (!lanes.includes(parent)) lanes[freeLane()] = parent;
    while (lanes.length && lanes.at(-1) === null) lanes.pop();
    rows.push({ commit, index, lane: Math.min(lane, maxLanes - 1) });
  });
  const byHash = new Map(rows.map((row) => [row.commit.hash, row]));
  const edges = [];
  for (const row of rows) {
    (row.commit.parents || []).forEach((hash, order) => {
      const parent = byHash.get(hash);
      // A parent beyond the loaded history still gets a line running off the bottom.
      edges.push({ from: row, to: parent || null, merge: order > 0 });
    });
  }
  const width = Math.min(maxLanes, Math.max(1, ...rows.map((row) => row.lane + 1), ...edges.map((edge) => (edge.to ? edge.to.lane + 1 : 1))));
  return { rows, edges, width };
}

// SVG path for one edge. First-parent lines stay in the child's lane and bend into the parent at the end;
// merge lines bend out of the child at once and then run down the parent's lane, as in GitKraken.
export function edgePath(edge, { rowHeight, laneWidth, total }) {
  const x = (lane) => lane * laneWidth + laneWidth / 2;
  const y = (index) => index * rowHeight + rowHeight / 2;
  const x1 = x(edge.from.lane), y1 = y(edge.from.index);
  if (!edge.to) return `M ${x1} ${y1} L ${x1} ${total * rowHeight}`;
  const x2 = x(edge.to.lane), y2 = y(edge.to.index);
  if (x1 === x2) return `M ${x1} ${y1} L ${x2} ${y2}`;
  const bend = rowHeight * 0.8;
  if (edge.merge) return `M ${x1} ${y1} C ${x1} ${y1 + bend * 0.6}, ${x2} ${y1 + bend * 0.4}, ${x2} ${y1 + bend} L ${x2} ${y2}`;
  return `M ${x1} ${y1} L ${x1} ${y2 - bend} C ${x1} ${y2 - bend * 0.6}, ${x2} ${y2 - bend * 0.4}, ${x2} ${y2}`;
}

// GitKraken / GitLens lane palette, so the graph reads the way those tools do.
export const laneColors = ['#15a0bf', '#0669f7', '#8e00c2', '#c517b6', '#d90171', '#cd0101', '#f25d2e', '#f2ca33', '#7bd938', '#2ece9d'];
export const laneColor = (lane) => laneColors[lane % laneColors.length];
