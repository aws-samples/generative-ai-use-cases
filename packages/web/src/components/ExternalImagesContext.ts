import { createContext } from 'react';

/**
 * Whether Markdown loads images from other sites. False for web search answers: a web page could
 * make the model write an image whose URL carries the conversation to another site. Such an image
 * is shown as a link.
 */
export const ExternalImagesContext = createContext(true);
