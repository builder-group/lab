import { describe, expect, it } from 'vitest';
import { getEngine } from './runtime';

// What the engine answers for the exports the rest of the suite doesn't reach. The values are its current output.

type Call = (...args: unknown[]) => unknown;
const engine = (): Record<string, Call> => getEngine() as unknown as Record<string, Call>;
const call = (name: string, ...args: unknown[]): unknown => (engine()[name] as Call)(...args);
const parsed = (name: string, ...args: unknown[]): unknown => JSON.parse(call(name, ...args) as string) as unknown;
const load = (diagram: unknown): number => call('load_diagram', JSON.stringify(diagram)) as number;

type Port = { id: string; type: string; role?: string; ordinal?: number };
const node = (id: string, type: string, ports: Port[], data: Record<string, unknown> = {}): unknown => ({ id, type, x: 0, y: 0, data: { properties: [], componentId: type, ...data }, ports });
const wire = (id: string, from: string, fromPort: string, to: string, toPort: string, extra: Record<string, unknown> = {}): unknown => ({ id, sourceNodeId: from, sourcePortId: fromPort, targetNodeId: to, targetPortId: toPort, ...extra });
const dcPorts: Port[] = [{ id: 'p', type: 'DC+' }, { id: 'n', type: 'DC-' }];
const options = JSON.stringify({ systemVoltage: 12, temperatureRating: 90, allowedVoltageDrop: 3 });

const battery = node('bat', 'battery', dcPorts, { componentId: 'victron-lithium-battery-ng', label: 'Bank', properties: [{ id: 'nominal-voltage', name: 'Nominal Voltage', value: '12 V' }] });
const load15A = node('load', 'load', dcPorts, { componentId: 'custom-dc', label: 'Pump', properties: [{ id: 'rated-current', name: 'Rated current', value: 15 }] });

/** Battery, a Class T holder on its DC+, a busbar, and a 15 A load. */
const mainFuseDiagram = {
	nodes: [
		battery,
		node('main', 'victron-lynx-class-t-power-in', [{ id: 'a', type: 'DC+', role: 'bat' }, { id: 'b', type: 'DC+', role: 'bus' }]),
		node('bus', 'busbar', [{ id: 'x', type: 'DC+', role: 'bus' }, { id: 'y', type: 'DC+', role: 'bus' }]),
		load15A
	],
	wires: [wire('w1', 'bat', 'p', 'main', 'a'), wire('w2', 'main', 'b', 'bus', 'x'), wire('w3', 'bus', 'y', 'load', 'p')]
};

/** Battery, an inline fuse, and a 15 A load. */
const inlineFuseDiagram = {
	nodes: [battery, node('fuse', 'fuse', [{ id: 'i', type: 'DC+', role: 'in' }, { id: 'o', type: 'DC+', role: 'out' }], { componentId: 'anl-fuse' }), load15A],
	wires: [wire('w1', 'bat', 'p', 'fuse', 'i'), wire('w2', 'fuse', 'o', 'load', 'p')]
};

/** A fused block with one way feeding a load. */
const fuseBlockDiagram = {
	nodes: [
		node('block', 'blue-sea-anl-block-dual', [{ id: 'p', type: 'DC+', role: 'bat' }, { id: 'n', type: 'DC-' }, { id: 'o1', type: 'DC+', role: 'out' }, { id: 'o2', type: 'DC+', role: 'out' }]),
		node('inverter', 'custom-dc', dcPorts, { label: 'Inverter', properties: [{ id: 'rated-power', name: 'Power', value: 2400 }] })
	],
	wires: [wire('w1', 'block', 'o1', 'inverter', 'p')]
};

/** A fuse left pointing at something that's gone. */
const staleFuseDiagram = {
	nodes: [node('holder', 'victron-lynx-class-t-power-in', [{ id: 'b1', type: 'DC+', role: 'bat', ordinal: 1 }, { id: 'b2', type: 'DC+', role: 'bat', ordinal: 2 }, { id: 'n', type: 'DC-' }], { fuses: [{ amp: '', connectedNodeId: 'gone', slotId: 3, style: '' }] })],
	wires: []
};

/** A battery bank with a loose fuse in front of a load. */
const bankFuseDiagram = {
	nodes: [
		node('bank', 'victron-superpack-ng', dcPorts, { properties: [{ id: 'system-voltage', name: 'Nominal Voltage', value: '12.8 V' }, { id: 'capacity', name: 'Capacity', value: '280 Ah' }, { id: 'chemistry', name: 'Chemistry', value: 'Lithium Ion' }], category: 'batteries' }),
		node('fuse', 'anl-fuse', [{ id: 'a', type: 'DC+' }, { id: 'b', type: 'DC+' }]),
		node('pump', 'bilge-pump', dcPorts, { label: 'Pump', properties: [{ id: 'rated-current', name: 'Rated Current', value: '10 A' }] })
	],
	wires: [wire('w1', 'bank', 'p', 'fuse', 'b'), wire('w2', 'fuse', 'b', 'pump', 'p')]
};

/** A fuse too small a family for the device behind it. */
const overCapacityFuseDiagram = {
	nodes: [
		node('winch', 'winch', dcPorts, { label: 'Winch' }),
		node('fuse', 'mersen-uscc1', [{ id: 'a', type: 'DC+', role: 'in' }, { id: 'b', type: 'DC+', role: 'out' }]),
		node('generator', 'dc-generator', dcPorts, { label: 'Generator', properties: [{ id: 'rated-current', name: 'Rated Current', value: '120 A' }] })
	],
	wires: [wire('w1', 'winch', 'p', 'fuse', 'a'), wire('w2', 'fuse', 'b', 'generator', 'p')]
};

const panelFigures = [{ id: 'voc', name: 'Voc', value: 50 }, { id: 'isc', name: 'Isc', value: 12 }, { id: 'vmp', name: 'Vmp', value: 42 }, { id: 'imp', name: 'Imp', value: 11 }, { id: 'rated-power', name: 'Rated Power', value: 450 }];
const panel = (id: string): unknown => node(id, 'solar', [{ id: 'p', type: 'PV+' }, { id: 'n', type: 'PV-' }], { componentId: 'bougerv-rigid-solar-panel', properties: panelFigures });

/** Two panels in series into a charge controller. */
const solarDiagram = {
	nodes: [panel('pv1'), panel('pv2'), node('mppt', 'mppt', [{ id: 'pp', type: 'PV+' }, { id: 'pn', type: 'PV-' }, { id: 'bp', type: 'DC+' }, { id: 'bn', type: 'DC-' }], { properties: [{ id: 'max-pv-voc', name: 'Max PV Voc', value: 150 }] })],
	wires: [wire('link', 'pv1', 'n', 'pv2', 'p'), wire('pos', 'pv1', 'p', 'mppt', 'pp'), wire('neg', 'pv2', 'n', 'mppt', 'pn')]
};

const selector = {
	id: 'switch',
	data: { switchTopology: 'multi-step-dc1-2' },
	ports: [
		{ id: 'p0', type: 'DC+', role: 'common' },
		{ id: 'p1', type: 'DC+', role: 'position' },
		{ id: 'p2', type: 'DC+', role: 'position' }
	]
};

const acSources = {
	id: 'switch',
	data: { componentId: 'custom-dc', classifiedArchetype: 'ac-source-selector' },
	ports: [
		{ id: 'L-in-0', type: 'L', role: 'in' },
		{ id: 'L-in-1', type: 'L', role: 'in' }
	]
};

const changeover = {
	id: 'switch',
	data: { switchTopology: 'ac-source-3-split' },
	ports: [
		{ id: 'p0', type: 'L', role: 'in' },
		{ id: 'p1', type: 'L2', role: 'in' },
		{ id: 'p2', type: 'N', role: 'in' },
		{ id: 'p3', type: 'L', role: 'in' },
		{ id: 'p4', type: 'L2', role: 'in' },
		{ id: 'p5', type: 'N', role: 'in' },
		{ id: 'p6', type: 'L', role: 'in' },
		{ id: 'p7', type: 'L2', role: 'in' },
		{ id: 'p8', type: 'N', role: 'in' },
		{ id: 'p9', type: 'L', role: 'out' },
		{ id: 'p10', type: 'L2', role: 'out' },
		{ id: 'p11', type: 'N', role: 'out' }
	]
};

describe('the exported API', () => {
	it('has these exports, taking these numbers of arguments', () => {
		const api = Object.entries(getEngine())
			.filter(([, value]) => typeof value === 'function')
			.map(([name, value]) => `${name}/${(value as Call).length}`)
			.sort();
		expect(api).toMatchInlineSnapshot(`
			[
			  "adjust_wire_for_node_move/1",
			  "ambient_derating_factor/3",
			  "arc_at_closest_point/3",
			  "archetype_capabilities/1",
			  "are_alternative_throws/3",
			  "auto_layout/2",
			  "auto_populate_distributor_fuses/2",
			  "auto_size_fuse_on_connection/3",
			  "awg_to_mm2/1",
			  "bake_all_bundles/2",
			  "bake_bundle/2",
			  "board_rail/2",
			  "breaker_at_most/1",
			  "build_class_t_power_in_fuses/3",
			  "build_pv_string_fuses/3",
			  "bundle_wires/2",
			  "classify_layout_zones/1",
			  "cold_voc_multiplier/1",
			  "compare_ids/2",
			  "component_capabilities/2",
			  "compute_member_offsets/2",
			  "compute_shared_corridor_span/1",
			  "count_user_overridden_distributor_fuses/1",
			  "count_user_overridden_fuses/1",
			  "current_source_label/1",
			  "default/1",
			  "describe_node/1",
			  "design_alternatives/1",
			  "design_system/1",
			  "detect_string_configuration/2",
			  "effective_archetype/2",
			  "effective_parallel_count/2",
			  "engine_version/0",
			  "extract_leading_number/1",
			  "find_ac_peer_runs/2",
			  "find_connected_batteries/2",
			  "find_connected_components/2",
			  "find_connected_dc_appliances/2",
			  "find_paired_dc_run/2",
			  "find_pv_path/3",
			  "find_pv_peer_runs/2",
			  "format_wire_size/2",
			  "free_diagram/1",
			  "get_ac_voltage/1",
			  "get_battery_bank_ah/1",
			  "get_effective_voltage_for_wire/3",
			  "get_string_electrical_summary/2",
			  "get_system_voltage/1",
			  "grouping_derating_factor/3",
			  "grow_bundle_span/2",
			  "guide_circuit/1",
			  "guide_conductor_ampacity/3",
			  "guide_dcdc/1",
			  "guide_fuse_size/1",
			  "guide_inverter/1",
			  "guide_solar_array/1",
			  "guide_wire_size/1",
			  "initSync/1",
			  "installation_method_id/2",
			  "is_lynx_bolted_bus_connection/2",
			  "is_multi_step_topology/1",
			  "is_on_bundle_span/4",
			  "load_circuit/2",
			  "load_diagram/1",
			  "locate_property/2",
			  "loom_geometry/1",
			  "members_still_cover_spine/2",
			  "multi_step_plan/1",
			  "natural_corridor/2",
			  "node_geometry/1",
			  "normalize_orth_polyline/1",
			  "normalize_orth_polyline_tagged/1",
			  "point_seg_dist/6",
			  "polyline_length/1",
			  "read_concept/1",
			  "recalculate_all_inline_fuses/2",
			  "recalculate_distributor_fuses/2",
			  "recalculate_main_battery_fuses/2",
			  "resolve_terminal_groups/1",
			  "route_all_auto_wires/2",
			  "route_new_wire/2",
			  "route_wire_midpoints/1",
			  "run_validation/2",
			  "session_count/0",
			  "settle/2",
			  "settle_and_bake_bundle/2",
			  "should_auto_size_wire/2",
			  "simulate_energy_flow/2",
			  "size_main_battery_fuse_at_node/3",
			  "size_wire/3",
			  "slot_fuse_family/4",
			  "sub_polyline/3",
			  "suggest_distributor_slot_rating/4",
			  "suggest_distributor_slot_rating_for_group/4",
			  "switch_path_exists/3",
			  "switch_topologies/0",
			  "switch_topology/1",
			  "tidy_corridors/2",
			  "tidy_layout/2",
			  "tie_groups/2",
			  "trace_circuit_runs/1",
			  "validation_rules/0",
			  "validation_thresholds/0",
			  "vehicle_battery_ids/1",
			  "wire_area_mm2/3",
			  "wire_stroke_width/2",
			  "wire_type/2",
			]
		`);
	});

	it('counts open sessions', () => {
		const before = call('session_count') as number;
		const handle = load(inlineFuseDiagram);
		expect(call('session_count')).toBe(before + 1);
		call('free_diagram', handle);
		expect(call('session_count')).toBe(before);
	});

	it('states its thresholds and switch types', () => {
		expect(parsed('validation_thresholds')).toMatchInlineSnapshot(`
			{
			  "groundBondSlack": 0.95,
			  "inverterOversizeTolerance": 1.2,
			  "stringsNeedingFuses": 3,
			}
		`);
		expect((parsed('switch_topologies') as { id: string }[]).map((topology) => topology.id)).toMatchInlineSnapshot(`
			[
			  "on-off",
			  "selector-3-position",
			  "selector-4-position",
			  "dual-circuit",
			  "dual-circuit-plus",
			  "ac-source-2",
			  "ac-source-3",
			  "ac-source-4",
			  "ac-source-2-split",
			  "ac-source-3-split",
			  "ac-source-2-dual-out",
			  "multi-step-dc1-2",
			  "multi-step-dc1-3",
			  "multi-step-dc1-4",
			  "multi-step-dc1-5",
			  "multi-step-dc1-6",
			  "multi-step-dc1-7",
			  "multi-step-dc1-8",
			  "multi-step-dc1-9",
			  "multi-step-dc2-2",
			  "multi-step-dc2-3",
			  "multi-step-dc2-4",
			  "multi-step-dc2-5",
			  "multi-step-dc2-6",
			  "multi-step-dc2-7",
			  "multi-step-dc2-8",
			  "multi-step-dc2-9",
			  "multi-step-ac2-2",
			  "multi-step-ac2-3",
			  "multi-step-ac2-4",
			  "multi-step-ac2-5",
			  "multi-step-ac2-6",
			  "multi-step-ac2-7",
			  "multi-step-ac2-8",
			  "multi-step-ac2-9",
			  "multi-step-ac3-2",
			  "multi-step-ac3-3",
			  "multi-step-ac3-4",
			  "multi-step-ac3-5",
			  "multi-step-ac3-6",
			  "multi-step-ac3-7",
			  "multi-step-ac3-8",
			  "multi-step-ac3-9",
			]
		`);
	});

	it('knows what an archetype can do', () => {
		expect(parsed('archetype_capabilities', 'solar-panel')).toMatchInlineSnapshot(`
			{
			  "defaultDCLoadCurrent": null,
			  "hasDCControlSupply": false,
			  "hasDirectConnectTerminalPost": false,
			  "hasIndependentMppts": false,
			  "hasIntegratedMainFuse": false,
			  "hasIntegratedSolarCharger": false,
			  "isACDCCharger": false,
			  "isACDistributionPanel": false,
			  "isACLoad": false,
			  "isACProtection": false,
			  "isATS": false,
			  "isAlternator": false,
			  "isAlternatorRegulator": false,
			  "isBattery": false,
			  "isBusbar": false,
			  "isChargeController": false,
			  "isChassisGround": false,
			  "isCombBusbar": false,
			  "isCrankingLoad": false,
			  "isDCDCCharger": false,
			  "isDCFuseOrBreaker": false,
			  "isDCGenerator": false,
			  "isDCLoad": false,
			  "isDCOutlet": false,
			  "isDinRail": false,
			  "isDinRailMount": false,
			  "isDirectConnectBus": false,
			  "isDirectConnectTerminalMount": false,
			  "isElectricPropulsion": false,
			  "isFuseBox": false,
			  "isFusedBusbar": false,
			  "isHydroConverter": false,
			  "isHydroGenerator": false,
			  "isInlineFuse": false,
			  "isIntegratedPowerSystem": false,
			  "isIntermittentLoad": false,
			  "isInverter": false,
			  "isInverterCharger": false,
			  "isIsolationSwitch": false,
			  "isLeisureBattery": false,
			  "isLynxDistributor": false,
			  "isLynxPowerIn": false,
			  "isMC4Connector": false,
			  "isMarineEngine": false,
			  "isPVCombiner": false,
			  "isPassThroughControl": false,
			  "isPlug": false,
			  "isSelectorSwitch": false,
			  "isShorePower": false,
			  "isShunt": false,
			  "isSolarPanel": false,
			  "isStarterBattery": false,
			  "isSwitchOrControl": false,
			  "isVSR": false,
			  "isWindChargeController": false,
			  "isWindTurbine": false,
			  "isWireJunction": false,
			}
		`);
	});
});

describe('small helpers', () => {
	it('reads numbers and orders ids', () => {
		expect(call('extract_leading_number', '12.5 A')).toBe(12.5);
		expect(call('extract_leading_number', 'none')).toBeUndefined();
		expect(call('compare_ids', 'a', 'b')).toMatchInlineSnapshot(`-1`);
		expect(call('compare_ids', 'a10', 'a9')).toMatchInlineSnapshot(`-1`);
		expect(call('cold_voc_multiplier', -10)).toMatchInlineSnapshot(`1.14`);
		expect(call('cold_voc_multiplier', -60)).toMatchInlineSnapshot(`1.25`);
	});

	it('measures polylines', () => {
		const line = new Float64Array([0, 0, 10, 0, 10, 10]);
		expect(call('polyline_length', line)).toBe(20);
		expect(call('point_seg_dist', 1, 3, 0, 0, 0, 0)).toMatchInlineSnapshot(`3.1622776601683795`);
		expect(call('arc_at_closest_point', line, 10, 5)).toMatchInlineSnapshot(`15`);
		expect([...(call('sub_polyline', line, 5, 15) as Float64Array)]).toMatchInlineSnapshot(`
			[
			  5,
			  0,
			  10,
			  0,
			  10,
			  5,
			]
		`);
		expect(call('is_on_bundle_span', line, 5, 0, 1)).toMatchInlineSnapshot(`true`);
		expect([...(call('compute_member_offsets', new Float64Array([2, 4]), 1) as Float64Array)]).toMatchInlineSnapshot(`
			[
			  -2.5,
			  1.5,
			]
		`);
		expect([...(call('normalize_orth_polyline_tagged', new Float64Array([0, 0, 10, 5, 20, 5])) as Float64Array)]).toMatchInlineSnapshot(`
			[
			  0,
			  0,
			  10,
			  5,
			  0,
			  -1,
			  5,
			  20,
			  5,
			]
		`);
	});
});

describe('layout and routing', () => {
	it('sorts parts into zones', () => {
		expect(parsed('classify_layout_zones', JSON.stringify([[{ id: 'a' }], []]))).toMatchInlineSnapshot(`
			{
			  "a": "dc-loads",
			}
		`);
	});

	it('lays out a board rail and a loom', () => {
		expect(parsed('board_rail', JSON.stringify([{ id: 'b', type: 'mcb' }]), 0)).toMatchInlineSnapshot(`
			{
			  "evenRuns": [
			    [
			      "b",
			    ],
			  ],
			  "fitsMainSwitch": true,
			  "ownWays": [],
			  "railOrder": [
			    "b",
			  ],
			  "wayDevices": [
			    "b",
			  ],
			}
		`);
		const end = (side: string, offset: number): { id: string; side: string; offset: number } => ({ id: `p${offset * 10}`, side, offset });
		const bundle = {
			nodes: [
				{ id: 'a', type: 'custom', x: 0, y: 0, ports: [end('right', 0.1), end('right', 0.2)], data: { width: 100, height: 60 } },
				{ id: 'b', type: 'custom', x: 900, y: 300, ports: [end('left', 0.1), end('left', 0.2)], data: { width: 100, height: 60 } }
			],
			wires: [
				wire('w1', 'a', 'p1', 'b', 'p1', { midpoints: [{ x: 150, y: 30 }, { x: 800, y: 30 }], bundleId: 'B' }),
				wire('w2', 'a', 'p2', 'b', 'p2', { midpoints: [{ x: 150, y: 40 }, { x: 800, y: 40 }], bundleId: 'B', bundleSpec: { spine: [{ x: 200, y: 30 }, { x: 700, y: 30 }] } })
			]
		};
		expect(parsed('loom_geometry', JSON.stringify(bundle))).toMatchInlineSnapshot(`
			{
			  "bundles": [
			    {
			      "id": "B",
			      "members": [
			        {
			          "key": "ep:a.p1__b.p1",
			          "leadId": "w1",
			          "offset": -1.5,
			          "order": 0,
			          "width": 2,
			          "wireIds": [
			            "w1",
			          ],
			        },
			        {
			          "key": "ep:a.p2__b.p2",
			          "leadId": "w2",
			          "offset": 1.5,
			          "order": 1,
			          "width": 2,
			          "wireIds": [
			            "w2",
			          ],
			        },
			      ],
			      "specWireId": "w2",
			      "tieSpacing": 14,
			      "totalWidth": 5,
			    },
			  ],
			  "coherentBundleIds": [
			    "B",
			  ],
			  "crossingCount": 0,
			  "finalPoints": [
			    [
			      "w1",
			      [
			        100,
			        5,
			        150,
			        5,
			        150,
			        30,
			        900,
			        30,
			        900,
			        305,
			      ],
			    ],
			    [
			      "w2",
			      [
			        100,
			        10,
			        150,
			        10,
			        150,
			        40,
			        900,
			        40,
			        900,
			        310,
			      ],
			    ],
			  ],
			  "laneHalfWidths": [],
			  "skeletons": [
			    [
			      "w1",
			      [
			        100,
			        5,
			        150,
			        5,
			        150,
			        30,
			        900,
			        30,
			        900,
			        305,
			      ],
			    ],
			    [
			      "w2",
			      [
			        100,
			        10,
			        150,
			        10,
			        150,
			        40,
			        900,
			        40,
			        900,
			        310,
			      ],
			    ],
			  ],
			  "strandCopies": [
			    [
			      "w1",
			      "w1",
			      false,
			      [
			        150,
			        30,
			        800,
			        30,
			      ],
			    ],
			    [
			      "w2",
			      "w2",
			      false,
			      [
			        150,
			        40,
			        800,
			        40,
			      ],
			    ],
			  ],
			  "strandGroups": [
			    [
			      "ep:a.p1__b.p1",
			      [
			        "w1",
			      ],
			    ],
			    [
			      "ep:a.p2__b.p2",
			      [
			        "w2",
			      ],
			    ],
			  ],
			  "strokeWidths": [
			    [
			      "w1",
			      2,
			    ],
			    [
			      "w2",
			      2,
			    ],
			  ],
			}
		`);
	});

	it('keeps a wire when its node moves', () => {
		expect(parsed('adjust_wire_for_node_move', JSON.stringify({ nodes: [], wire: { id: 'x' }, movedNodeId: 'x' }))).toMatchInlineSnapshot(`[]`);
	});
});

describe('switches', () => {
	it('groups terminals and knows which ones connect', () => {
		expect(parsed('resolve_terminal_groups', JSON.stringify(changeover))).toMatchInlineSnapshot(`
			{
			  "p0": {
			    "group": "src1",
			    "lane": "L",
			  },
			  "p1": {
			    "group": "src1",
			    "lane": "L2",
			  },
			  "p10": {
			    "group": "out",
			    "lane": "L2",
			  },
			  "p11": {
			    "group": "out",
			    "lane": "N",
			  },
			  "p2": {
			    "group": "src1",
			    "lane": "N",
			  },
			  "p3": {
			    "group": "src2",
			    "lane": "L",
			  },
			  "p4": {
			    "group": "src2",
			    "lane": "L2",
			  },
			  "p5": {
			    "group": "src2",
			    "lane": "N",
			  },
			  "p6": {
			    "group": "src3",
			    "lane": "L",
			  },
			  "p7": {
			    "group": "src3",
			    "lane": "L2",
			  },
			  "p8": {
			    "group": "src3",
			    "lane": "N",
			  },
			  "p9": {
			    "group": "out",
			    "lane": "L",
			  },
			}
		`);
		expect(call('switch_path_exists', JSON.stringify(selector), 'p0', 'p1')).toBe(true);
		expect(call('switch_path_exists', JSON.stringify(acSources), 'L-in-0', 'L-in-1')).toBe(false);
		expect(call('are_alternative_throws', JSON.stringify(selector), 'p1', 'p2')).toBe(true);
		expect(call('are_alternative_throws', JSON.stringify(selector), 'p0', 'p1')).toBe(false);
	});
});

describe('fuses', () => {
	it('sizes a main battery fuse', () => {
		const handle = load(mainFuseDiagram);
		expect(parsed('size_main_battery_fuse_at_node', handle, 'main', options)).toMatchInlineSnapshot(`
			{
			  "calculationInfo": {
			    "calculatedMin": 16.5,
			    "comparison": "Sources 0A × 1.25 = 0.0A  vs  Loads 15A × 1.1 = 16.5A — loads only",
			    "multiplier": 1.1,
			    "multiplierLabel": "10% non-continuous load buffer",
			    "ratedCurrent": 15,
			    "source": "Loads 15A × 1.1 = 16.5A — Sources: none detected; Loads (15A total):;   • Pump: 15A",
			    "sourceBreakdown": [
			      "Sources: none detected",
			      "Loads (15A total):",
			      "  • Pump: 15A",
			    ],
			    "wasAutoSized": true,
			  },
			  "rating": "225A",
			}
		`);
		expect(parsed('build_class_t_power_in_fuses', handle, 'main', options)).toMatchInlineSnapshot(`
			[
			  {
			    "amp": "225A",
			    "calculationInfo": {
			      "calculatedMin": 16.5,
			      "comparison": "Sources 0A × 1.25 = 0.0A  vs  Loads 15A × 1.1 = 16.5A — loads only",
			      "multiplier": 1.1,
			      "multiplierLabel": "10% non-continuous load buffer",
			      "ratedCurrent": 15,
			      "source": "Loads 15A × 1.1 = 16.5A — Sources: none detected; Loads (15A total):;   • Pump: 15A",
			      "sourceBreakdown": [
			        "Sources: none detected",
			        "Loads (15A total):",
			        "  • Pump: 15A",
			      ],
			      "wasAutoSized": true,
			    },
			    "connectedNodeId": "bat",
			    "label": "Bank",
			  },
			]
		`);
		expect(parsed('recalculate_main_battery_fuses', load(bankFuseDiagram), options)).toMatchInlineSnapshot(`
			[
			  {
			    "basedOnCurrent": 10,
			    "basedOnDevice": "Loads (10A × 1.1)",
			    "comparison": "Sources 0A × 1.25 = 0.0A  vs  Loads 10A × 1.1 = 11.0A — loads only",
			    "fuseNodeId": "fuse",
			    "multiplier": 1.1,
			    "multiplierLabel": "10% non-continuous load buffer",
			    "sourceBreakdown": [
			      "Sources: none detected",
			      "Loads (10A total):",
			      "  • Pump: 10A",
			    ],
			    "suggestedRating": 35,
			  },
			]
		`);
		expect(parsed('find_connected_batteries', handle, 'main')).toMatchInlineSnapshot(`
			[
			  {
			    "componentId": "victron-lithium-battery-ng",
			    "label": "Bank",
			    "nodeId": "bat",
			    "portKind": "DC+",
			  },
			]
		`);
		expect(call('is_lynx_bolted_bus_connection', handle, 'w2')).toBe(false);
		call('free_diagram', handle);
	});

	it('treats a direct wire as bolted', () => {
		const diagram = { ...mainFuseDiagram, wires: [wire('w1', 'bat', 'p', 'main', 'a'), wire('w2', 'main', 'b', 'bus', 'x', { connectionType: 'direct' })] };
		const handle = load(diagram);
		expect(call('is_lynx_bolted_bus_connection', handle, 'w2')).toBe(true);
		call('free_diagram', handle);
	});

	it('sizes an inline fuse', () => {
		const handle = load(inlineFuseDiagram);
		expect(parsed('auto_size_fuse_on_connection', handle, 'w2', options)).toMatchInlineSnapshot(`
			{
			  "basedOnCurrent": 15,
			  "basedOnDevice": "Loads (15A × 1.1)",
			  "comparison": "Sources 0A × 1.25 = 0.0A  vs  Loads 15A × 1.1 = 16.5A — loads only",
			  "fuseNodeId": "fuse",
			  "multiplier": 1.1,
			  "multiplierLabel": "10% non-continuous load buffer",
			  "sourceBreakdown": [
			    "Sources: none detected",
			    "Loads (15A total):",
			    "  • Pump: 15A",
			  ],
			  "suggestedRating": 35,
			}
		`);
		expect(parsed('recalculate_all_inline_fuses', load(overCapacityFuseDiagram), options)).toMatchInlineSnapshot(`
			[
			  {
			    "basedOnCurrent": 120,
			    "basedOnDevice": "Generator",
			    "familyCapExceeded": true,
			    "familyMax": 30,
			    "fuseNodeId": "fuse",
			    "multiplier": 1.1,
			    "multiplierLabel": "10% non-continuous load buffer",
			    "suggestedRating": 30,
			  },
			]
		`);
		call('free_diagram', handle);
	});

	it('fills and rates a fuse box', () => {
		const stale = load(staleFuseDiagram);
		expect(parsed('auto_populate_distributor_fuses', stale, options)).toMatchInlineSnapshot(`
			[
			  {
			    "fuses": [
			      {
			        "amp": "",
			        "label": "",
			        "slotId": 3,
			      },
			    ],
			    "nodeId": "holder",
			  },
			]
		`);
		expect(parsed('recalculate_distributor_fuses', stale, options)).toMatchInlineSnapshot(`
			[
			  {
			    "fuses": [
			      {
			        "amp": "",
			        "label": "",
			        "slotId": 3,
			      },
			    ],
			    "nodeId": "holder",
			  },
			]
		`);
		const handle = load(fuseBlockDiagram);
		expect(parsed('suggest_distributor_slot_rating', handle, 'block', 'inverter', options)).toMatchInlineSnapshot(`
			{
			  "calculationInfo": {
			    "calculatedMin": 220.00000000000003,
			    "multiplier": 1.1,
			    "multiplierLabel": "10% non-continuous load buffer",
			    "ratedCurrent": 200,
			    "source": "Loads 200A × 1.1 = 220.0A — Sources: none detected; Loads (200A total):;   • Inverter: 200A",
			    "wasAutoSized": true,
			  },
			  "rating": "225A",
			}
		`);
		call('free_diagram', handle);
	});
});

describe('solar', () => {
	it('reads a string', () => {
		const handle = load(solarDiagram);
		const configuration = call('detect_string_configuration', handle, JSON.stringify(['pv1', 'pv2']));
		expect(JSON.parse(configuration as string)).toMatchInlineSnapshot(`
			{
			  "isPureParallel": false,
			  "isPureSeries": true,
			  "maxPanelsPerString": 2,
			  "parallelStringCount": 1,
			  "strings": [
			    {
			      "panelIds": [
			        "pv1",
			        "pv2",
			      ],
			    },
			  ],
			  "totalPanels": 2,
			}
		`);
		expect(parsed('get_string_electrical_summary', handle, configuration)).toMatchInlineSnapshot(`
			{
			  "configDescription": "2 panels in series",
			  "singleStringImp": 11,
			  "singleStringIsc": 12,
			  "stringVoc": 100,
			  "totalImp": 11,
			  "totalIsc": 12,
			  "totalWattage": 900,
			}
		`);
		expect(parsed('find_pv_path', handle, 'pv1', 'mppt')).toMatchInlineSnapshot(`
			[
			  "pv1",
			  "pv2",
			  "mppt",
			]
		`);
		expect(parsed('find_pv_peer_runs', handle, 'pos')).toMatchInlineSnapshot(`
			[
			  "neg",
			]
		`);
		call('free_diagram', handle);
	});

	it('gives each string a fuse', () => {
		const combiner = node('box', 'mcb', [{ id: 'in1', type: 'PV+', role: 'in', ordinal: 1 }, { id: 'neg1', type: 'PV-', ordinal: 1 }, { id: 'in2', type: 'PV+', role: 'in', ordinal: 2 }, { id: 'neg2', type: 'PV-', ordinal: 2 }]);
		const handle = load({ nodes: [combiner, panel('pv1'), panel('pv2')], wires: [wire('a', 'pv1', 'p', 'box', 'in1'), wire('b', 'pv2', 'p', 'box', 'in2')] });
		expect(parsed('build_pv_string_fuses', handle, 'box', options)).toMatchInlineSnapshot(`
			[
			  {
			    "amp": "20A",
			    "calculationInfo": {
			      "calculatedMin": 18.75,
			      "multiplier": 1.5625,
			      "multiplierLabel": "1.25 × 1.25 = 1.5625 (PV string OCPD, NEC 690.9(B) / IEC §712.433)",
			      "ratedCurrent": 12,
			      "source": "Solar array Isc 12.0A",
			      "wasAutoSized": true,
			    },
			    "connectedNodeId": "pv1",
			    "label": "String 1",
			    "position": 1,
			  },
			  {
			    "amp": "20A",
			    "calculationInfo": {
			      "calculatedMin": 18.75,
			      "multiplier": 1.5625,
			      "multiplierLabel": "1.25 × 1.25 = 1.5625 (PV string OCPD, NEC 690.9(B) / IEC §712.433)",
			      "ratedCurrent": 12,
			      "source": "Solar array Isc 12.0A",
			      "wasAutoSized": true,
			    },
			    "connectedNodeId": "pv2",
			    "label": "String 2",
			    "position": 2,
			  },
			]
		`);
		call('free_diagram', handle);
	});
});
