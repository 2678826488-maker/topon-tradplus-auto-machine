// Offline migration only. A separate admission fence must keep every writer
// stopped from before this script until the new instance takes ownership.
import { copyRequestGate } from '../src/migrate-request-gate.mjs';

const emit = (status, error_code = null) => process.stdout.write(JSON.stringify({
  step: 'REQUEST_GATE_SNAPSHOT', status, error_code,
}) + '\n');

try {
  const [source, target, ...extra] = process.argv.slice(2);
  if (!source || !target || extra.length) throw Error('ARGUMENTS_INVALID');
  await copyRequestGate(source, target);
  emit('SUCCESS');
} catch (error) {
  const known = new Set(['ARGUMENTS_INVALID', 'SOURCE_INVALID', 'TARGET_INVALID', 'GATE_INVALID', 'GATE_BUSY']);
  emit('FAILED', known.has(error?.message) ? error.message : 'SNAPSHOT_FAILED');
  process.exitCode = 1;
}
