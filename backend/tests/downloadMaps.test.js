const fs = require('fs');
const os = require('os');
const path = require('path');
const { buildGraph, direction, download } = require('../scripts/downloadMaps');

describe('OSM one-way tagging', () => {
  test.each([
    [{ oneway: 'yes' }, 1],
    [{ oneway: 'true' }, 1],
    [{ oneway: '1' }, 1],
    [{ oneway: 'no' }, 0],
    [{ oneway: '-1' }, -1],
    [{ oneway: 'reverse' }, -1],
    [{ junction: 'roundabout' }, 1],
    [{ junction: 'circular' }, 1],
    [{ junction: 'roundabout', oneway: 'no' }, 0],
    [{ highway: 'motorway' }, 1],
    [{ highway: 'motorway', oneway: 'no' }, 0],
    [{ highway: 'residential' }, 0],
    [{ oneway: 'yes', 'oneway:motor_vehicle': 'no' }, 0],
    [{ 'oneway:vehicle': '-1' }, -1],
    [{ oneway: 'reversible' }, null],
    [{ oneway: 'alternating' }, null],
  ])('%j -> %p', (tags, expected) => expect(direction(tags)).toBe(expected));
});

describe('buildGraph', () => {
  const nodes = [
    { type: 'node', id: 1, lat: 0, lon: 0 },
    { type: 'node', id: 2, lat: 0, lon: 0.001 },
    { type: 'node', id: 3, lat: 0, lon: 0.002 },
    { type: 'node', id: 9, lat: 1, lon: 1 }, // not on any kept way
  ];

  test('oneway=-1 edges point against the way order', () => {
    const { edges } = buildGraph([...nodes, { type: 'way', nodes: [1, 2, 3], tags: { oneway: '-1' } }]);
    expect(edges.map((e) => [e.source, e.target, e.isOneWay])).toEqual([['2', '1', true], ['3', '2', true]]);
  });

  test('two-way edges are marked two-way; weights are segment lengths; unused nodes dropped', () => {
    const graph = buildGraph([...nodes, { type: 'way', nodes: [1, 2], tags: {} }]);
    expect(graph.edges).toHaveLength(1);
    expect(graph.edges[0].isOneWay).toBe(false);
    expect(graph.edges[0].weight).toBeCloseTo(111.19, 1); // 0.001 degrees of longitude at the equator
    expect(graph.nodes.map((n) => n.id)).toEqual(['1', '2']);
  });

  test('time-dependent ways are left out rather than guessed', () => {
    const graph = buildGraph([...nodes, { type: 'way', nodes: [1, 2], tags: { oneway: 'reversible' } }]);
    expect(graph.edges).toHaveLength(0);
  });
});

describe('download never overwrites city data with a bad reply', () => {
  const OLD = '{"existing":true}';
  let dir;
  let file;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'routewise-maps-'));
    file = path.join(dir, 'map_london.json');
    fs.writeFileSync(file, OLD);
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    jest.restoreAllMocks();
  });

  const reply = (body, status = 200) => async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  const run = (fetchImpl) => download('london', { fetchImpl, dataDir: dir });
  const road = {
    elements: [
      { type: 'node', id: 1, lat: 51.5, lon: -0.12 },
      { type: 'node', id: 2, lat: 51.501, lon: -0.12 },
      { type: 'way', id: 10, nodes: [1, 2], tags: { highway: 'residential' } },
    ],
  };

  test.each([
    ['HTTP error', reply('Bad gateway', 502), /HTTP 502/],
    ['XML error page', reply('<?xml version="1.0"?><osm><remark>busy</remark></osm>'), /non-JSON/],
    ['truncated JSON body', reply('{"elements":[{"type":"node","id":1,"lat":51.5'), /non-JSON/],
    ['HTTP 200 with runtime-error remark', reply({ ...road, remark: 'runtime error: Query timed out in "query" at line 1 after 91 seconds.' }), /Query timed out/],
    ['reply without elements', reply({ version: 0.6 }), /no elements/],
    ['reply with no roads', reply({ elements: [] }), /no roads/],
    ['network failure', async () => { throw new TypeError('fetch failed'); }, /fetch failed/],
  ])('%s: rejects and keeps the existing file', async (_label, fetchImpl, message) => {
    await expect(run(fetchImpl)).rejects.toThrow(message);
    expect(fs.readFileSync(file, 'utf8')).toBe(OLD);
    expect(fs.readdirSync(dir)).toEqual(['map_london.json']);
  });

  test('a complete reply replaces the file', async () => {
    await run(reply(road));
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(saved.name).toBe('London');
    expect(saved.nodes).toHaveLength(2);
    expect(fs.readdirSync(dir)).toEqual(['map_london.json']);
  });
});
