import { useRef, useEffect, useState } from 'react';
import useScreen from './useScreen';

const useFollow = () => {
  const { isScrolledUp, scrollToBottom } = useScreen();

  // The element that contains the scrollable element
  // The size is expected to be dynamic
  // In the case of the chat page, it is an element that wraps the message
  const scrollableContainer = useRef<HTMLDivElement>(null);

  // Whether to follow or not
  // Follow until the user scrolls up, and again from the bottom of the page
  const [following, setFollowing] = useState(true);

  // Monitor the size change of scrollableContainer
  useEffect(() => {
    if (scrollableContainer.current) {
      const observer = new ResizeObserver(() => {
        // If the screen size changes, follow
        if (following) {
          scrollToBottom();
        }
      });

      observer.observe(scrollableContainer.current);

      return () => {
        observer.disconnect();
      };
    }
  }, [following, scrollToBottom]);

  // If manually scrolled up, set following to false
  // If the page is at the bottom again, set following to true
  useEffect(() => {
    setFollowing(!isScrolledUp);
  }, [isScrolledUp, setFollowing]);

  return {
    setFollowing,
    scrollableContainer,
  };
};

export default useFollow;
