// What a command works with, found once per run: the project, its settings, the session's connection, the key of
// that connection, the agent the session acts as, and the policy in force. Nothing here prints the key.
import { keyFor } from './client.mjs';
import { areasOf, committedPolicy, connectionFor, effectivePolicy, readConfig } from './config.mjs';
import { projectDir, stop } from './keyfile.mjs';

// What a command works with, found once: the project, its settings, the session's connection, its key, the policy.
export function context(env = process.env) {
  const dir = projectDir();
  if (!dir) stop('This folder is not inside a project connected to Ainoflow: run node .ainoflow/run.mjs setup in the project first.');
  const config = readConfig(dir);
  const connection = connectionFor(config, env);
  const stored = keyFor(connection.label, env);
  const { policy, ignored } = effectivePolicy(config.policy, committedPolicy(dir));
  if (ignored.length) console.error(`note: not in force until committed: ${ignored.join(', ')}`);
  return { dir, config, connection, label: connection.label, stored, agent: env.AINOFLOW_AGENT || stored.agentId || stored.agentName, policy, env };
}

// A command of an area runs only on a connection that holds the area.
export function needArea(ctx, area) {
  if (!areasOf(ctx.connection).includes(area)) {
    stop(`This session works on the connection "${ctx.connection.name}", which has no ${area}. Start a session on a connection that has it with AINOFLOW_CONNECTION=<name>, or add the area with the ainoflow-connect-project skill.`);
  }
}

