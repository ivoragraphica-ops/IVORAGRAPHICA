export interface Contact {
  email: string;
  tags?: string[];
  [key: string]: any;
}

export interface SendResult {
  email: string;
  status: 'success' | 'error' | 'skipped';
  error?: string;
  errorType?: 'hard_bounce' | 'soft_bounce' | 'config_or_auth' | 'suppressed';
  smtpCode?: string;
}

export interface EmailTemplate {
  id: string;
  name: string;
  subject?: string; // Kept for backward compatibility
  subjects?: string[];
  isAbTesting?: boolean;
  body: string;
}

export interface CampaignHistoryItem {
  id: string;
  subject: string;
  completedAt: number;
  totalSent: number;
  successCount: number;
  successPercentage: number;
}

export interface SuppressedContact {
  email: string;
  reason: 'bounced' | 'unsubscribed' | 'manual_blacklist';
  source: string;
  addedAt: number;
}

export interface SuppressionAuditEntry {
  id: string;
  email: string;
  previousReason: 'bounced' | 'unsubscribed' | 'manual_blacklist';
  reConsentNote: string;
  confirmedBy: string;
  reinstatedAt: number;
}
