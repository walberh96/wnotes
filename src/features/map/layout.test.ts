import { moving, ring, settle, simulate, type Body } from "./layout";

const body = (id: string, links: number): Body => ({ id, r: 4 + links, links });

describe("the layout", () => {
  it("comes to rest, with linked notes near each other and no two on top of each other", () => {
    const bodies = [body("hub", 3), body("a", 1), body("b", 1), body("c", 1), body("far", 1), body("away", 1)];
    const [hub, a, b, c, far, away] = bodies;
    const sim = simulate(bodies, [
      { source: hub, target: a },
      { source: hub, target: b },
      { source: hub, target: c },
      { source: far, target: away },
    ]);
    expect(moving(sim)).toBe(true);
    settle(sim);
    expect(moving(sim)).toBe(false);
    const gap = (p: Body, q: Body) => Math.hypot(p.x! - q.x!, p.y! - q.y!);
    for (const leaf of [a, b, c]) expect(gap(hub, leaf)).toBeLessThan(gap(hub, far));
    for (const p of bodies) for (const q of bodies) if (p !== q) expect(gap(p, q)).toBeGreaterThan(p.r + q.r);
  });

  it("takes the shape of the room: wider than tall in a wide window, taller than wide in a tall one", () => {
    const shape = (aspect: number) => {
      const bodies = Array.from({ length: 40 }, (_, i) => body(`n${i}`, 2));
      settle(simulate(bodies, bodies.slice(1).map((b, i) => ({ source: bodies[Math.floor(i / 2)], target: b })), aspect));
      const xs = bodies.map((b) => b.x!);
      const ys = bodies.map((b) => b.y!);
      return (Math.max(...xs) - Math.min(...xs)) / (Math.max(...ys) - Math.min(...ys));
    };
    expect(shape(1.8)).toBeGreaterThan(1.25);
    expect(shape(0.6)).toBeLessThan(0.85);
  });

  it("lays the same notes out the same way every time", () => {
    const run = () => {
      const bodies = [body("a", 1), body("b", 2), body("c", 1)];
      settle(simulate(bodies, [{ source: bodies[0], target: bodies[1] }, { source: bodies[1], target: bodies[2] }]));
      return bodies.map((p) => [p.x, p.y]);
    };
    expect(run()).toEqual(run());
  });
});

describe("the ring of notes with no link", () => {
  const graph = [
    { x: -200, y: 0, r: 10 },
    { x: 200, y: 0, r: 10 },
    { x: 150, y: 110, r: 6 },
    { x: 0, y: -120, r: 6 },
  ];

  it("goes around every linked note, clear of them", () => {
    const { spots, orbits } = ring(12, graph);
    expect(orbits).toHaveLength(1);
    expect(spots).toHaveLength(12);
    for (const s of spots) for (const g of graph) expect(Math.hypot(s.x - g.x, s.y - g.y)).toBeGreaterThan(30);
    // around the middle of the graph: as many to the left as to the right
    expect(spots.filter((s) => s.x < -1).length).toBe(spots.filter((s) => s.x > 1).length);
  });

  it("keeps its notes apart, on a second ring when the first is full", () => {
    const { spots, orbits } = ring(400, graph);
    expect(orbits.length).toBeGreaterThan(1);
    expect(spots).toHaveLength(400);
    let nearest = Infinity;
    for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) nearest = Math.min(nearest, Math.hypot(spots[i].x - spots[j].x, spots[i].y - spots[j].y));
    expect(nearest).toBeGreaterThan(12);
    const far = spots.map((s) => Math.hypot(s.x, s.y));
    expect(Math.max(...far) - Math.min(...far)).toBeGreaterThan(20);
  });

  it("stands alone around a free middle when no note is linked", () => {
    const { spots } = ring(8, []);
    expect(spots).toHaveLength(8);
    for (const s of spots) expect((s.x / 250) ** 2 + (s.y / 140) ** 2).toBeCloseTo(1);
    expect(ring(0, graph)).toEqual({ spots: [], orbits: [] });
  });
});
