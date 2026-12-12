'use client';

import { GameIcon } from '@/components/GameIcon';
import '@/app/colony-guide-entry.css';

export function ColonyGuideEntry({ onOpen }: { onOpen: () => void }) {
  return <button type="button" className="card colonyGuideEntry" data-guide-entry aria-haspopup="dialog" onClick={onOpen}>
    <span className="colonyGuideEntryIcon" aria-hidden="true"><GameIcon name="help" size={30} /></span>
    <span className="colonyGuideEntryText"><strong>Справочник колониста</strong><span>Ресурсы, производство и развитие базы</span></span>
    <GameIcon name="arrow" size={20} className="colonyGuideEntryArrow" />
  </button>;
}
