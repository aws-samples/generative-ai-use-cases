import { FileLimit } from 'generative-ai-use-cases';

// Converse limits each file by its base64 size, not by Claude's 32 MB request (#1922)
export const agentCoreFileLimit: FileLimit = {
  accept: {
    doc: [
      '.csv',
      '.doc',
      '.docx',
      '.html',
      '.md',
      '.pdf',
      '.txt',
      '.xls',
      '.xlsx',
      '.yaml',
      '.json',
    ],
    image: ['.jpg', '.jpeg', '.png', '.gif', '.webp'],
    video: [],
  },
  maxFileCount: 5,
  maxFileSizeMB: 4.5,
  maxPdfFileSizeMB: 20,
  maxImageFileCount: 5,
  maxImageFileSizeMB: 3.75,
  maxVideoFileCount: 0,
  maxVideoFileSizeMB: 0,
};
