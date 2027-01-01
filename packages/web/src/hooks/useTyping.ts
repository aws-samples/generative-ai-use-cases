import { useEffect, useMemo, useState } from 'react';
import useUserSetting from './useUserSetting';

const TYPING_DELAY = 10;

const useTyping = (typing?: boolean) => {
  const { settingTypingAnimation } = useUserSetting();
  const [typingTextInput, setTypingTextInput] = useState('');
  const [currentIndex, setCurrentIndex] = useState(0);
  const [animating, setAnimating] = useState(false);

  useEffect(() => {
    if (typing) {
      // When the animation starts
      if (!animating) {
        setAnimating(true);
      }
    } else {
      // When the animation is completed or when the animation is not specified from the beginning
      if (!animating) {
        setCurrentIndex(0);
      }
    }
  }, [typing, animating, setAnimating, setCurrentIndex]);

  // The number of remaining characters that need to be input
  const remainingTextLength = useMemo(() => {
    return typingTextInput.length - currentIndex;
  }, [currentIndex, typingTextInput]);

  // The unit of the number of characters to input at a time
  const inputUnit = useMemo(() => {
    // Advance by a tenth of what is left. There is no upper limit: each step
    // renders the whole text again, so steps take longer as the text grows, and
    // a fixed limit would make long outputs (e.g. code) fall behind the stream.
    const unit = Math.floor(remainingTextLength / 10) + 1;
    // If not typing, the output has ended, so input at least 10 characters
    return typing ? unit : Math.max(unit, 10);
  }, [typing, remainingTextLength]);

  useEffect(() => {
    if (animating && currentIndex <= typingTextInput.length + 1) {
      const timeout = setTimeout(() => {
        if (currentIndex < typingTextInput.length + 1) {
          setCurrentIndex(currentIndex + inputUnit);
        } else {
          // When the input string reaches the end, if typing is false, end the animation
          if (!typing) {
            setAnimating(false);
          }
        }
      }, TYPING_DELAY);

      return () => clearTimeout(timeout);
    }
  }, [
    typingTextInput,
    currentIndex,
    animating,
    typing,
    setCurrentIndex,
    setAnimating,
    inputUnit,
  ]);

  const typingTextOutput = useMemo(() => {
    if (!settingTypingAnimation) {
      return typingTextInput;
    }

    if (animating) {
      return typingTextInput.slice(0, currentIndex);
    } else {
      // If animating is false, return typingTextInput as is
      return typingTextInput;
    }
  }, [typingTextInput, currentIndex, animating, settingTypingAnimation]);

  return {
    setTypingTextInput,
    typingTextOutput,
  };
};

export default useTyping;
