// The switches every room follows, with their defaults and limits. Pure, so
// the Node server (settings.js) and the hosted Worker share one definition.

// name: [type, default, limits]
export const SCHEMA = {
  videoCalls: ['boolean', true],
  voiceChat: ['boolean', true],
  chat: ['boolean', true],
  uploads: ['boolean', true],          // "Play from this phone"
  guests: ['boolean', true],           // let people in from the internet (Funnel), with the password
  trustTailnet: ['boolean', false],    // my tailnet devices skip the password
  maxPeople: ['integer', 8, { min: 2, max: 50 }],
  callMax: ['integer', 4, { min: 2, max: 8 }],
};

// One switch's value, checked; throws with a message a person can read.
export function checkValue(key, value) {
  const spec = SCHEMA[key];
  if (!spec) throw new Error(`There is no setting called ${key}`);
  const [type, , lim] = spec;
  if (type === 'boolean') {
    if (typeof value !== 'boolean') throw new Error(`${key} is on or off (true or false)`);
    return value;
  }
  const n = Number(value);
  if (!Number.isInteger(n) || n < lim.min || n > lim.max) throw new Error(`${key} is a whole number from ${lim.min} to ${lim.max}`);
  return n;
}
