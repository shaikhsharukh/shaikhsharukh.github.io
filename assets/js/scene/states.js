// Section order → scene state index used by the shaders (see goal() in simulate.wgsl).
export const STATES = ['field', 'orbit', 'streams', 'grid', 'network', 'converge', 'blocks'];

export const stateIndex = (section) => Math.max(0, STATES.indexOf(section.dataset.state));
