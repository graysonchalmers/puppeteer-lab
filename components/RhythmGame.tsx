
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/

import React, { useRef, useState, useEffect, useCallback } from 'react';
import { Canvas } from '@react-three/fiber';
import { GameStatus, NoteData } from '../types';
import { DEMO_CHART, SONG_URL } from '../constants';
import { useMediaPipe } from '../hooks/useMediaPipe';
import { COLORS } from '../types';
import GameScene from './GameScene';
import WebcamPreview from './WebcamPreview';
import { Play, RefreshCw, VideoOff, Hand, Sparkles, ArrowLeft } from 'lucide-react';

interface RhythmGameProps {
  onBack: () => void;
}

const RhythmGame: React.FC<RhythmGameProps> = ({ onBack }) => {
  const [gameStatus, setGameStatus] = useState<GameStatus>(GameStatus.LOADING);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [multiplier, setMultiplier] = useState(1);
  const [health, setHealth] = useState(100);

  const audioRef = useRef<HTMLAudioElement>(new Audio(SONG_URL));
  const videoRef = useRef<HTMLVideoElement>(null);
  
  const { isCameraReady, handPositionsRef, lastResultsRef, error: cameraError } = useMediaPipe(videoRef);

  // Game Logic Handlers
  const handleNoteHit = useCallback((note: NoteData, goodCut: boolean) => {
     let points = 100;
     if (goodCut) points += 50; 

     if (navigator.vibrate) {
         navigator.vibrate(goodCut ? 40 : 20);
     }

     setCombo(c => {
       const newCombo = c + 1;
       if (newCombo > 30) setMultiplier(8);
       else if (newCombo > 20) setMultiplier(4);
       else if (newCombo > 10) setMultiplier(2);
       else setMultiplier(1);
       return newCombo;
     });

     setScore(s => s + (points * multiplier));
     setHealth(h => Math.min(100, h + 2));
  }, [multiplier]);

  const handleNoteMiss = useCallback((note: NoteData) => {
      setCombo(0);
      setMultiplier(1);
      setHealth(h => {
          const newHealth = h - 15;
          if (newHealth <= 0) {
             setTimeout(() => endGame(false), 0);
             return 0;
          }
          return newHealth;
      });
  }, []);

  const startGame = async () => {
    if (!isCameraReady) return;
    
    setScore(0);
    setCombo(0);
    setMultiplier(1);
    setHealth(100);

    DEMO_CHART.forEach(n => { n.hit = false; n.missed = false; });

    try {
      if (audioRef.current) {
          audioRef.current.currentTime = 0;
          await audioRef.current.play();
          setGameStatus(GameStatus.PLAYING);
      }
    } catch (e) {
        console.error("Audio play failed", e);
        alert("Could not start audio. Please interact with the page first.");
    }
  };

  const endGame = (victory: boolean) => {
      setGameStatus(victory ? GameStatus.VICTORY : GameStatus.GAME_OVER);
      if (audioRef.current) {
          audioRef.current.pause();
      }
  };

  // Stop audio when component unmounts (user hits back)
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      }
    }
  }, []);

  useEffect(() => {
      if (gameStatus === GameStatus.LOADING && isCameraReady) {
          setGameStatus(GameStatus.IDLE);
      }
  }, [isCameraReady, gameStatus]);

  return (
    <div className="relative w-full h-full bg-canvas overflow-hidden font-sans">
      
      {/* Navigation Header */}
      <div className="absolute top-4 left-4 z-50 flex items-center gap-3">
          <button 
            onClick={onBack} title="All demos" data-testid="back"
            className="flex items-center gap-2 bg-raised hover:bg-hover px-3.5 py-1.5 rounded-lg border border-line transition-colors text-xs text-ink cursor-pointer"
          >
              <ArrowLeft size={16} /> Demos
          </button>
          <span className="text-xs text-muted border-l border-line pl-3">
            Tempo Strike
          </span>
      </div>

      {/* Hidden Video for Processing */}
      <video 
        ref={videoRef} 
        className="absolute opacity-0 pointer-events-none"
        playsInline
        muted
        autoPlay
        style={{ width: '640px', height: '480px' }}
      />

      {/* 3D Canvas */}
      <Canvas shadows dpr={[1, 2]}>
          {gameStatus !== GameStatus.LOADING && (
             <GameScene 
                gameStatus={gameStatus}
                audioRef={audioRef}
                handPositionsRef={handPositionsRef}
                chart={DEMO_CHART}
                onNoteHit={handleNoteHit}
                onNoteMiss={handleNoteMiss}
                onSongEnd={() => endGame(true)}
             />
          )}
      </Canvas>

      {/* Webcam Mini-Map Preview */}
      <WebcamPreview 
          videoRef={videoRef} 
          resultsRef={lastResultsRef} 
          isCameraReady={isCameraReady} 
      />

      {/* UI Overlay */}
      <div className="absolute inset-0 pointer-events-none flex flex-col justify-between p-6 z-10">
          
          {/* HUD (Top) */}
          <div className="flex justify-between items-start text-ink w-full mt-12">
             {/* Health Bar */}
             <div className="w-1/3 max-w-xs">
                 <div className="h-4 bg-hover rounded-full overflow-hidden border border-line">
                     <div 
                        className={`h-full transition-colors duration-300 ease-out ${health > 50 ? 'bg-ok' : health > 20 ? 'bg-warn' : 'bg-bad'}`}
                        style={{ width: `${health}%` }}
                     />
                 </div>
                 <p className="text-xs mt-1 opacity-70">Health</p>
             </div>

             {/* Score & Combo */}
             <div className="text-center">
                 <h1 className="text-3xl font-semibold">
                     {score.toLocaleString()}
                 </h1>
                 <div className="mt-2 flex flex-col items-center">
                     <p className={`text-2xl font-semibold ${combo > 10 ? 'text-accent' : 'text-muted'} transition-colors`}>
                         {combo}x combo
                     </p>
                     {multiplier > 1 && (
                         <span className="text-sm px-2 py-1 bg-raised rounded-full mt-1">
                             {multiplier}x score
                         </span>
                     )}
                 </div>
             </div>
             
             <div className="w-1/3"></div>
          </div>

          {/* Menus (Centered) */}
          <div className="absolute inset-0 flex items-center justify-center pointer-events-auto">
              
              {gameStatus === GameStatus.LOADING && (
                  <div className="bg-canvas p-8 rounded-xl flex flex-col items-center border border-line">
                      <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-strong mb-6"></div>
                      <h2 className="text-2xl text-ink font-semibold mb-2">Starting the game</h2>
                      <p className="text-muted">{!isCameraReady ? "Waiting for camera..." : "Loading assets..."}</p>
                      {cameraError && <p className="text-bad mt-4 max-w-xs text-center">{cameraError}</p>}
                  </div>
              )}

              {gameStatus === GameStatus.IDLE && (
                  <div className="bg-canvas p-8 rounded-xl text-center border border-line max-w-lg">
                      <div className="mb-6 flex justify-center">
                         <Sparkles className="w-10 h-10 text-accent" />
                      </div>
                      <h1 className="text-3xl font-semibold text-ink mb-6">
                          Tempo Strike
                      </h1>
                      <div className="space-y-4 text-muted mb-8">
                          <p className="flex items-center justify-center gap-2">
                              <Hand className="w-5 h-5 text-muted" /> 
                              <span>Stand back so your hands are visible.</span>
                          </p>
                          <p>Use your <span style={{ color: COLORS.left }} className="font-semibold">left</span> and <span style={{ color: COLORS.right }} className="font-semibold">right</span> hands.</p>
                          <p>Slash the sparks to the beat.</p>
                      </div>

                      {!isCameraReady ? (
                           <div className="flex items-center justify-center text-bad gap-2 bg-raised p-4 rounded-lg">
                               <VideoOff /> Camera not ready yet.
                           </div>
                      ) : (
                          <button 
                              title="Start the song"
                              onClick={startGame}
                              className="bg-accent text-accentink text-sm font-semibold py-2.5 px-6 rounded-md transition-colors flex items-center justify-center mx-auto gap-3"
                          >
                              <Play fill="currentColor" /> Start
                          </button>
                      )}
                  </div>
              )}

              {(gameStatus === GameStatus.GAME_OVER || gameStatus === GameStatus.VICTORY) && (
                  <div className="bg-canvas p-8 rounded-xl text-center border border-line">
                      <h2 className={`text-3xl font-semibold mb-4 ${gameStatus === GameStatus.VICTORY ? 'text-ink' : 'text-ink'}`}>
                          {gameStatus === GameStatus.VICTORY ? "Song complete" : "Out of health"}
                      </h2>
                      <p className="text-ink text-base mb-8">Final Score: {score.toLocaleString()}</p>
                      <button 
                          title="Back to the start"
                          onClick={() => setGameStatus(GameStatus.IDLE)}
                          className="bg-raised hover:bg-hover text-ink text-sm py-2.5 px-6 rounded-md flex items-center justify-center mx-auto gap-2 transition-colors"
                      >
                          <RefreshCw /> Play Again
                      </button>
                  </div>
              )}
          </div>
      </div>
    </div>
  );
};

export default RhythmGame;
