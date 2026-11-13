// Types for the calls made to public/engine/wireframed_engine.js, which pnpm engine:build generates.
// JSON strings go in and come out, as in the Rust API.
export interface EngineBindings {
	initSync(options: { module: WebAssembly.Module }): unknown;
	engine_version(): string;

	load_diagram(diagramJson: string): number;
	free_diagram(handle: number): void;
	get_system_voltage(handle: number): number;
	get_battery_bank_ah(handle: number): number | undefined;
	trace_circuit_runs(handle: number): string;
	run_validation(handle: number, optionsJson: string): string;
	settle(handle: number, optionsJson: string): string;
	count_user_overridden_fuses(handle: number): number;
	count_user_overridden_distributor_fuses(handle: number): number;
	size_wire(handle: number, wireId: string, optionsJson: string): string;
	should_auto_size_wire(handle: number, wireId: string): boolean;
	effective_parallel_count(handle: number, wireId: string): number;
	wire_type(handle: number, wireId: string): string;
	find_paired_dc_run(handle: number, runId: string): string;
	find_pv_peer_runs(handle: number, runId: string): string;
	find_ac_peer_runs(handle: number, runId: string): string;
	simulate_energy_flow(handle: number, optionsJson: string): string;

	node_geometry(nodeJson: string): string;
	normalize_orth_polyline(points: Float64Array): Float64Array;
	route_wire_midpoints(optionsJson: string): string;
	route_all_auto_wires(diagramJson: string, optionsJson: string): string;
	auto_layout(diagramJson: string, optionsJson: string): string;
	tidy_layout(diagramJson: string, optionsJson: string): string;

	bundle_wires(diagramJson: string, optionsJson: string): string;
	tie_groups(diagramJson: string, optionsJson: string): string;
	bake_all_bundles(diagramJson: string, optionsJson: string): string;
	bake_bundle(diagramJson: string, optionsJson: string): string;
	settle_and_bake_bundle(diagramJson: string, optionsJson: string): string;
	members_still_cover_spine(diagramJson: string, optionsJson: string): boolean;
	natural_corridor(diagramJson: string, optionsJson: string): string;
	wire_stroke_width(thickness: string, size: number): number;
	design_system(inputJson: string): string;
	design_alternatives(inputJson: string): string;
	load_circuit(componentId: string, portTypesJson: string): string | undefined;
	read_concept(inputJson: string): string;
	route_new_wire(diagramJson: string, optionsJson: string): string;
	tidy_corridors(diagramJson: string, optionsJson: string): string;
	grow_bundle_span(diagramJson: string, optionsJson: string): string;
	compute_shared_corridor_span(inputJson: string): string;
	validation_rules(): string;
	validation_thresholds(): string;
	archetype_capabilities(archetype: string): string;
	current_source_label(source: string): string;
	awg_to_mm2(awg: string): number | undefined;
	vehicle_battery_ids(handle: number): string;
	get_string_electrical_summary(handle: number, groupJson: string): string;
	cold_voc_multiplier(temperatureC: number): number;
	switch_topology(nodeJson: string): string;
	switch_topologies(): string;
	is_multi_step_topology(id: string): boolean;
	multi_step_plan(id: string): string | undefined;
	breaker_at_most(optionsJson: string): string;
	component_capabilities(componentId: string, archetype?: string): string;
	describe_node(nodeJson: string): string;
	find_connected_batteries(handle: number, nodeId: string): string;
	find_connected_dc_appliances(handle: number, nodeId: string): string;
	find_connected_components(handle: number, nodeId: string): string;
	slot_fuse_family(handle: number, nodeId: string, connectedJson: string, position?: number): string;
	suggest_distributor_slot_rating_for_group(handle: number, nodeId: string, groupJson: string, optionsJson: string): string;
	size_main_battery_fuse_at_node(handle: number, nodeId: string, optionsJson: string): string;
	build_class_t_power_in_fuses(handle: number, nodeId: string, optionsJson: string): string;
	build_pv_string_fuses(handle: number, nodeId: string, optionsJson: string): string;

	guide_wire_size(optionsJson: string): string;
	guide_fuse_size(optionsJson: string): string;
	guide_solar_array(optionsJson: string): string;
	guide_inverter(optionsJson: string): string;
	guide_dcdc(optionsJson: string): string;
	guide_circuit(optionsJson: string): string;
	guide_conductor_ampacity(mm2: number, temperatureRating: number, standard?: string): number;
	ambient_derating_factor(standard: string, ambientC: number, temperatureRating?: number): number;
	grouping_derating_factor(standard: string, count: number, cap?: number): number;
	installation_method_id(standard: string, method?: string): string;
	format_wire_size(size: number, unit: string): string;
}
