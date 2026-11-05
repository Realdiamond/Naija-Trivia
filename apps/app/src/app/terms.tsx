/** The terms, in the app and at /terms on the web. */
import { TERMS } from '../features/legal/content';
import { LegalView } from '../features/legal/LegalView';

export default function Terms() {
  return <LegalView page={TERMS} />;
}
