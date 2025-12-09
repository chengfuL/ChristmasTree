
import React, { useEffect, useRef, useState, useCallback } from 'react';
import Webcam from 'react-webcam';
import * as tf from '@tensorflow/tfjs';
import * as handpose from '@tensorflow-models/handpose';
import { GestureType } from '../types';

interface GestureControllerProps {
  onGesture: (data: { gesture: GestureType; position: { x: number; y: number }, isDetected: boolean, handSize: number }) => void;
  isGuiVisible: boolean;
}

const GestureController: React.FC<GestureControllerProps> = ({ onGesture, isGuiVisible }) => {
  const webcamRef = useRef<Webcam>(null);
  const [model, setModel] = useState<handpose.HandPose | null>(null);
  const [loading, setLoading] = useState(true);
  const [cameraError, setCameraError] = useState(false);
  const [debugState, setDebugState] = useState<string>("-");
  const [loadingMessage, setLoadingMessage] = useState("Initializing AI Engine...");
  
  const onGestureRef = useRef(onGesture);
  useEffect(() => {
    onGestureRef.current = onGesture;
  }, [onGesture]);

  const lastDetectionTime = useRef(0);
  
  // STABILIZATION REFS
  const posHistory = useRef<{x:number, y:number}[]>([]); 
  const gestureHistory = useRef<GestureType[]>([]);
  const missedFrames = useRef(0); 

  // Load Model
  useEffect(() => {
    let isMounted = true;
    
    const loadModel = async () => {
      try {
        setLoadingMessage("Connecting to GPU...");
        await tf.ready();
        
        if (isMounted) setLoadingMessage("Loading Local AI Model...");
        
        const LOCAL_MODEL_URL = 'public/models/handpose/model.json';

        const net = await handpose.load({
            modelUrl: LOCAL_MODEL_URL,
            detectionConfidence: 0.8,
            iouThreshold: 0.3,
            scoreThreshold: 0.75
        } as any);
        
        if (isMounted) {
          setModel(net);
          setLoading(false);
        }
      } catch (err) {
        console.error("Failed to load handpose model:", err);
        if (isMounted) {
            setLoadingMessage("Network Error: Check Connection");
        }
      }
    };

    const timeoutId = setTimeout(() => {
        if (loading && isMounted) {
            setLoadingMessage("Downloading (First Run Takes Time)...");
        }
    }, 5000);

    loadModel();

    return () => {
        isMounted = false;
        clearTimeout(timeoutId);
    };
  }, []);

  // Loop
  const runDetection = useCallback(async () => {
    if (model && webcamRef.current && webcamRef.current.video && webcamRef.current.video.readyState === 4) {
      
      const now = Date.now();
      // Throttle detection to every 60ms for better responsiveness on pinch
      if (now - lastDetectionTime.current < 60) {
        requestAnimationFrame(runDetection);
        return;
      }
      lastDetectionTime.current = now;

      const video = webcamRef.current.video;
      
      if (video.videoWidth === 0 || video.videoHeight === 0) {
          requestAnimationFrame(runDetection);
          return;
      }

      try {
        const predictions = await model.estimateHands(video);

        if (predictions.length > 0) {
          missedFrames.current = 0;
          
          const hand = predictions[0];
          const landmarks = hand.landmarks;
          const wrist = landmarks[0];

          if (!wrist) {
              requestAnimationFrame(runDetection);
              return;
          }

          // --- 1. Position Calculation ---
          const rawX = -1 * ((wrist[0] / video.videoWidth) * 2 - 1); 
          const rawY = -1 * ((wrist[1] / video.videoHeight) * 2 - 1);
          
          posHistory.current.push({x: rawX, y: rawY});
          if (posHistory.current.length > 4) posHistory.current.shift(); // Reduce lag for picking

          const avgPos = posHistory.current.reduce((acc, curr) => ({ x: acc.x + curr.x, y: acc.y + curr.y }), {x:0, y:0});
          const count = posHistory.current.length;
          const x = avgPos.x / count;
          const y = avgPos.y / count;

          // --- 2. Advanced Gesture Detection ---
          
          const getDist = (p1: number[], p2: number[]) => {
             return Math.sqrt(Math.pow(p1[0] - p2[0], 2) + Math.pow(p1[1] - p2[1], 2)); 
          };

          // Landmarks:
          // 0: Wrist
          // 4: Thumb Tip
          // 8: Index Tip, 5: Index Base
          // 12: Middle Tip, 9: Middle Base
          // 16: Ring Tip, 13: Ring Base
          // 20: Pinky Tip, 17: Pinky Base

          // Calculate Hand Scale (Wrist to Middle Base) for normalization
          const handScale = getDist(landmarks[0], landmarks[9]) || 1;

          // Check extensions
          const isFingerExtended = (tipIdx: number, baseIdx: number) => {
              const tipDist = getDist(landmarks[0], landmarks[tipIdx]);
              return tipDist > handScale * 1.5; 
          };

          const indexExt = isFingerExtended(8, 5);
          const middleExt = isFingerExtended(12, 9);
          const ringExt = isFingerExtended(16, 13);
          const pinkyExt = isFingerExtended(20, 17);

          // Calculate Pinch Distance (Thumb Tip to Index Tip)
          const pinchDist = getDist(landmarks[4], landmarks[8]);
          // Threshold relative to hand scale (e.g., < 30% of palm size)
          const isPinching = pinchDist < (handScale * 0.35); 

          let currentGesture: GestureType = 'NONE';

          // LOGIC Priority: PINCH > OPEN/CLOSED
          if (isPinching) {
              currentGesture = 'PINCH';
          } else if (!indexExt && !middleExt && !ringExt && !pinkyExt) {
              currentGesture = 'CLOSED';
          } else if (indexExt && !middleExt && !ringExt && !pinkyExt) {
              currentGesture = 'POINT';
          } else if (indexExt && middleExt && ringExt && pinkyExt) {
              currentGesture = 'OPEN';
          } else {
              // Ambiguous states
              const extCount = [indexExt, middleExt, ringExt, pinkyExt].filter(Boolean).length;
              if (extCount >= 3) currentGesture = 'OPEN';
              else if (extCount <= 1) currentGesture = 'CLOSED';
              else currentGesture = 'NONE'; 
          }

          // Shorter history for faster response
          gestureHistory.current.push(currentGesture);
          if (gestureHistory.current.length > 4) gestureHistory.current.shift();
          
          // Voting
          const counts = gestureHistory.current.reduce((acc, curr) => {
              acc[curr] = (acc[curr] || 0) + 1;
              return acc;
          }, {} as Record<string, number>);
          
          const smoothedGesture = Object.keys(counts).reduce((a, b) => counts[a] > counts[b] ? a : b) as GestureType;

          setDebugState(smoothedGesture);

          if (onGestureRef.current) {
            onGestureRef.current({ 
                gesture: smoothedGesture,
                position: { x, y }, 
                isDetected: true,
                handSize: handScale / video.videoWidth 
            });
          }
        } else {
          missedFrames.current++;
          if (missedFrames.current > 5) {
              gestureHistory.current = [];
              posHistory.current = []; 
              setDebugState("NO HAND");
              if (onGestureRef.current) {
                onGestureRef.current({ gesture: 'NONE', position: {x:0, y:0}, isDetected: false, handSize: 0 });
              }
          }
        }
      } catch (err) {
        // Suppress ephemeral errors
      }
    }
    requestAnimationFrame(runDetection);
  }, [model]);

  useEffect(() => {
    if (model && !loading) {
      const timer = requestAnimationFrame(runDetection);
      return () => cancelAnimationFrame(timer);
    }
  }, [model, loading, runDetection]);

  const boxStyle = "w-28 h-36 md:w-48 md:h-36 rounded-lg border-[#d4af37]/50 bg-black/90 border overflow-hidden shadow-[0_0_20px_rgba(212,175,55,0.2)]";

  return (
    <div 
      className={`fixed bottom-4 right-4 z-50 transition-all duration-500 ease-in-out ${
        isGuiVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-10 pointer-events-none'
      }`}
    >
      <div className={`relative ${boxStyle}`}>
          
          {cameraError ? (
             <div className="flex flex-col items-center justify-center h-full text-[#d4af37] p-2 text-center gap-2">
                <span className="text-xl">📷</span>
                <span className="text-[10px] font-luxury uppercase tracking-widest">Camera Unavailable</span>
             </div>
          ) : (
            <>
                <Webcam
                    ref={webcamRef}
                    mirrored={true}
                    videoConstraints={{ facingMode: "user" }}
                    className={`w-full h-full object-cover transition-opacity duration-500 ${loading ? 'opacity-20' : 'opacity-80'}`}
                    onUserMediaError={() => setCameraError(true)}
                />
                {!loading && <div className="absolute inset-0 bg-gradient-to-b from-transparent via-[#d4af37]/10 to-transparent animate-scan pointer-events-none" />}
            </>
          )}
          
          {loading && !cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-[#d4af37] gap-2 p-4 bg-black/80 backdrop-blur-sm">
                  <div className="w-5 h-5 border-2 border-[#d4af37] border-t-transparent rounded-full animate-spin"></div>
                  <span className="text-[9px] font-luxury uppercase tracking-widest text-center animate-pulse">{loadingMessage}</span>
              </div>
          )}
          
          <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black via-black/90 to-transparent pt-6 pb-2 px-3 flex flex-col md:flex-row justify-end md:justify-between items-start md:items-end gap-0 md:gap-0">
            <span className="text-[9px] md:text-[8px] text-[#d4af37]/80 font-luxury tracking-widest uppercase mb-0.5 md:mb-0">Gesture</span>
            <span className={`text-[11px] md:text-[9px] font-mono font-bold ${
                debugState === 'PINCH' ? "text-[#00ffff]" : 
                debugState === 'POINT' ? "text-[#00ff00]" : 
                debugState === "OPEN" ? "text-white" : 
                "text-[#d4af37]"
            }`}>
                {debugState}
            </span>
          </div>
      </div>
      
      <style>{`
        @keyframes scan {
            0% { transform: translateY(-100%); }
            100% { transform: translateY(100%); }
        }
        .animate-scan {
            animation: scan 3s linear infinite;
        }
      `}</style>
    </div>
  );
};

export default GestureController;
