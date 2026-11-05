/** The privacy policy, in the app and at /privacy on the web (doc 10 §3.2). */
import { PRIVACY } from '../features/legal/content';
import { LegalView } from '../features/legal/LegalView';

export default function Privacy() {
  return <LegalView page={PRIVACY} />;
}
