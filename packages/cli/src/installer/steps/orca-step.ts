import type { Step } from './state.ts';

/** Where to get Orca. Kept in one place so the link is easy to correct. */
export const ORCA_URL = 'https://github.com/stablyai/orca';

/** Step 5: report Orca; no plugin install in this version. */
export const orcaStep: Step = async (state, io) => {
  const orca = state.detection?.orca;
  if (orca?.found === true) {
    io.out(`✔ Orca found (${orca.via})${orca.running ? '' : ', but it is not running'}: Orca mode`);
    return { ...state, orca: { mode: 'orca' } };
  }
  io.out(`! Orca not found. Continuing in manual mode. Get Orca at ${ORCA_URL}`);
  return { ...state, orca: { mode: 'manual' } };
};
