export function log(level: string, what: string, fields: object = {}) {
  console.log(JSON.stringify({ time: new Date().toISOString(), what, ...fields, level }));
}
