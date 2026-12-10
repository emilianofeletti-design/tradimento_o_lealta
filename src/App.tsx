import {useMemo, useState} from 'react';
import {GameBoard} from './components/GameBoard.tsx';
import {HomeScreen} from './components/HomeScreen.tsx';
import {LobbyView} from './components/LobbyView.tsx';
import {NotificationToastStack, OfflineIndicator} from './components/PWAInstallButton.tsx';
import {useGameSession} from './hooks/useGameSession.ts';
import {useNotifications} from './hooks/useNotifications.ts';

const CASTLE_BACKDROP_IMG = './src/assets/images/scottish_castle_backdrop_1796593804885.jpg';

export default function App() {
  const [backdropFailed, setBackdropFailed] = useState(false);

  const initialRoomCode = useMemo(() => {
    if (typeof window === 'undefined') return '';
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  }, []);

  const {
    permission,
    soundEnabled,
    toasts,
    toggleSound,
    requestPushPermission,
    notifyTurn,
    dismissToast,
  } = useNotifications();

  const {
    playerName,
    setPlayerName,
    playerAvatarId,
    setPlayerAvatarId,
    reshuffleBotAvatars,
    customServerUrl,
    setCustomServerUrl,
    hasLocalBackend,
    handoffLocked,
    handoffTarget,
    unlockHandoff,
    switchPassAndPlayViewer,
    addPassAndPlayPlayer,
    removePassAndPlayPlayer,
    view,
    wsStatus,
    error,
    clearError,
    hasSavedSolo,
    createMultiplayerRoom,
    joinMultiplayerRoom,
    startSoloOfflineLobby,
    startPassAndPlayLobby,
    resumeSoloOffline,
    leaveSession,
    updateTactics,
    launchMatch,
    restartToLobby,
    sendAction,
    sendWhisper,
    sendChat,
  } = useGameSession(notifyTurn);

  const isNightPhase = view?.phase === 'NIGHT_CONCLAVE';

  return (
    <div className="relative min-h-[100dvh] bg-[#0E1012] text-[#ECECE8]">
      {/* Translucent Castle Atmospheric Backdrop */}
      <div
        aria-hidden="true"
        className="fixed inset-0 z-0 pointer-events-none overflow-hidden select-none"
      >
        {!backdropFailed && (
          <img
            src={CASTLE_BACKDROP_IMG}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setBackdropFailed(true)}
            className={`w-full h-full object-cover object-center transition-opacity duration-700 ${
              !view
                ? 'opacity-[0.26]'
                : isNightPhase
                  ? 'opacity-[0.16]'
                  : 'opacity-[0.18]'
            }`}
          />
        )}
        {/* Measured contrast scrim ensuring WCAG AA readability on every panel */}
        <div
          className={`absolute inset-0 transition-colors duration-700 ${
            isNightPhase
              ? 'bg-gradient-to-b from-[#0E1012]/82 via-[#150E10]/70 to-[#0E1012]/94'
              : 'bg-gradient-to-b from-[#0E1012]/78 via-[#0E1012]/62 to-[#0E1012]/92'
          }`}
        />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(201,164,92,0.08),_transparent_62%)]" />
      </div>

      <div className="relative z-10">
        <OfflineIndicator />
        <NotificationToastStack toasts={toasts} onDismiss={dismissToast} />

        {!view ? (
          <HomeScreen
            initialRoomCode={initialRoomCode}
            playerName={playerName}
            onChangeName={setPlayerName}
            playerAvatarId={playerAvatarId}
            onChangeAvatar={setPlayerAvatarId}
            hasSavedSolo={hasSavedSolo}
            isConnecting={wsStatus === 'CONNECTING'}
            hasLocalBackend={hasLocalBackend}
            customServerUrl={customServerUrl}
            onChangeServerUrl={setCustomServerUrl}
            error={error}
            onClearError={clearError}
            onCreateMultiplayer={createMultiplayerRoom}
            onJoinMultiplayer={joinMultiplayerRoom}
            onStartSolo={startSoloOfflineLobby}
            onStartPassAndPlay={startPassAndPlayLobby}
            onResumeSolo={resumeSoloOffline}
            pushPermission={permission}
            soundEnabled={soundEnabled}
            onRequestPush={requestPushPermission}
            onToggleSound={toggleSound}
          />
        ) : view.phase === 'LOBBY' ? (
          <LobbyView
            view={view}
            error={error}
            onLeave={leaveSession}
            onUpdateTactics={updateTactics}
            onChangeAvatar={setPlayerAvatarId}
            onReshuffleBotAvatars={reshuffleBotAvatars}
            onAddLocalPlayer={addPassAndPlayPlayer}
            onRemoveLocalPlayer={removePassAndPlayPlayer}
            onLaunch={launchMatch}
          />
        ) : (
          <GameBoard
            view={view}
            wsStatus={wsStatus}
            pushPermission={permission}
            soundEnabled={soundEnabled}
            onRequestPush={requestPushPermission}
            onToggleSound={toggleSound}
            onLeave={leaveSession}
            onRestartToLobby={restartToLobby}
            onAction={sendAction}
            onSendChat={sendChat}
            onSendWhisper={sendWhisper}
            handoffLocked={handoffLocked}
            handoffTarget={handoffTarget}
            onUnlockHandoff={unlockHandoff}
            onSwitchLocalViewer={switchPassAndPlayViewer}
          />
        )}
      </div>
    </div>
  );
}
