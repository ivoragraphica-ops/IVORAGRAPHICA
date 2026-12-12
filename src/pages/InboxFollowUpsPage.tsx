import React from 'react';
import { ArrowRight } from 'lucide-react';
import { WorkspaceId } from '../app/workspaces';
import { Contact } from '../types';
import { FollowUpSequence, GmailFollowUpManager } from '../components/GmailFollowUpManager';
import { PageHeader } from '../components/ui/PageHeader';
import { Button } from '../components/ui/Button';

interface InboxFollowUpsPageProps {
  contacts: Contact[];
  trackedSentCount: number;
  completedCampaignCount: number;
  onTriggerFollowUp: (seq: FollowUpSequence, targetContacts: Contact[]) => void;
  onNavigate: (id: WorkspaceId) => void;
  addToast: (message: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const InboxFollowUpsPage: React.FC<InboxFollowUpsPageProps> = ({
  contacts,
  trackedSentCount,
  completedCampaignCount,
  onTriggerFollowUp,
  onNavigate,
  addToast,
}) => {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Inbox & Follow-ups"
        description="Sync Gmail replies reconciled against outbound campaign threads, and schedule unattended server-side follow-ups for non-replied recipients."
        secondaryActions={
          <Button
            variant="outline"
            size="md"
            onClick={() => onNavigate('studio')}
            icon={<ArrowRight className="w-4 h-4" />}
          >
            Open Studio
          </Button>
        }
      />

      <GmailFollowUpManager
        contacts={contacts}
        trackedSentCount={trackedSentCount}
        completedCampaignCount={completedCampaignCount}
        onTriggerFollowUp={onTriggerFollowUp}
        addToast={addToast}
      />
    </div>
  );
};
