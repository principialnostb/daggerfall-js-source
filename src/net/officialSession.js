// The official public relay and the local private host each use their own session implementation.
import { t } from '../systems/textManager.js';

let installed;
export let realmAccount;
export const officialSession = () => installed;

export async function installOfficialSession() {
  const url = new URL('../official-realm/0.1.16336/session.mjs', document.baseURI);
  const { OnlineSession, AccountFlow, accountCard, accountTokenMinter, bindLanguage } = await import(/* @vite-ignore */ url.href);
  if (typeof OnlineSession?.prototype?.askGsPass !== 'function') throw new Error('Unexpected public realm session version');
  bindLanguage(t);
  realmAccount = { AccountFlow, accountCard, accountTokenMinter };
  installed = class extends OnlineSession {
    // The local cosmetic service transmits clothing and animation details alongside the game session.
    visualPose() { return this._pose; }
  };
}
