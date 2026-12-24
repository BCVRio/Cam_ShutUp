#pragma once
#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "Goal.h"
#include "NunheadGameMode.generated.h"

class AFootball; class USoundBase; class UAudioComponent; class AMatchVenue; class ABotPlayer; class ACameraActor; class APlayerController; class ACamCharacter;

// How good the other side is. The defaults are Amateur, which is also what Cam's own team-mates play at.
struct FNunheadDiff
{
	const TCHAR* Name = TEXT("Amateur");
	float Spd = 1.f;       // outfield running speed
	float KSpd = 1.f;      // keeper's speed along his line
	float KReach = 0.f;    // cm added to the keeper's reach
	float Err = 0.25f;     // how far a kick strays
	float Shot = 1900.f;   // shot speed, cm/s
	float Cool = 1.f;      // time between touches
	bool bCorner = false;  // shoots for the corner away from the keeper
	bool bPass = false;    // passes forward to a team-mate
};

// Match flow: kick-off on the first touch, a 3 minute match, goals, near misses, goal kicks, celebrations, full time.
// Also the match options: difficulty (Amateur / Professional / Legendary), the ground (every MatchVenue in the level),
// a touchline TV camera, and a second player on the same screen, on either team.
// The referee's whistle, the crowd and Cam's mates' voices come from the sounds build_green.py imports; every path is optional.
UCLASS(Config=Game)
class NUNHEADGTA_API ANunheadGameMode : public AGameModeBase
{
	GENERATED_BODY()
public:
	ANunheadGameMode();
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Match") float MatchLength = 180.f;
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Match") float PitchHalfWidth = 1800.f;
	// testing aid: seconds after start to save a HighResShot to Saved/Screenshots (0 = never); set from the command line with
	// -ini:Game:[/Script/NunheadGTA.NunheadGameMode]:AutoScreenshotSeconds=20
	UPROPERTY(Config) float AutoScreenshotSeconds = 0.f;
	UPROPERTY(Config) float AutoScreenshotPitch = 0.f;     // degrees the camera tilts up for that shot (to see the trees)
	// match options; the same -ini: switch sets them for a test run
	UPROPERTY(Config) int32 Difficulty = -1;               // 0 Amateur, 1 Professional, 2 Legendary; -1 = the one last chosen in the game
	UPROPERTY(Config) bool bTVCamera = true;               // the touchline camera (C switches to the camera behind Cam)
	UPROPERTY(Config) FString StartVenue;                  // a MatchVenue's id to start at (empty = where the level has the goals)
	UPROPERTY(Config) int32 StartPlayer2 = 0;              // 0 off, 1 on Cam's team, 2 on the other team
	// the pitch frame comes from the two goals at BeginPlay: centre, the axis from the Rocco goal to the Rovers goal, half the distance
	UPROPERTY(BlueprintReadOnly, Category="Match") FVector PitchCentre = FVector::ZeroVector;
	UPROPERTY(BlueprintReadOnly, Category="Match") FVector PitchAxis = FVector::ForwardVector;
	UPROPERTY(BlueprintReadOnly, Category="Match") float PitchHalfLength = 2000.f;
	UPROPERTY(BlueprintReadOnly, Category="Match") int32 ScoreHome = 0;
	UPROPERTY(BlueprintReadOnly, Category="Match") int32 ScoreAway = 0;
	UPROPERTY(BlueprintReadOnly, Category="Match") float TimeLeft = 180.f;
	UPROPERTY(BlueprintReadOnly, Category="Match") bool bMatchOn = false;
	UPROPERTY(BlueprintReadOnly, Category="Match") bool bFullTime = false;
	UPROPERTY(BlueprintReadOnly, Category="Match") float CelebrateT = 0.f;
	UPROPERTY(BlueprintReadOnly, Category="Match") bool bLastGoalHome = true;
	UPROPERTY(BlueprintReadOnly, Category="Match") FString Message;
	UPROPERTY(BlueprintReadOnly, Category="Match") FString HomeName = TEXT("ROCCO");
	UPROPERTY(BlueprintReadOnly, Category="Match") FString AwayName = TEXT("ROVERS");
	UPROPERTY(BlueprintReadOnly, Category="Match") FString VenueName = TEXT("Nunhead Green");
	UPROPERTY(BlueprintReadOnly, Category="Match") int32 Player2Mode = 0;   // 0 off, 1 Cam's team, 2 the other team
	UPROPERTY(BlueprintReadOnly, Category="Match") AFootball* Ball = nullptr;
	// sounds by path (DefaultGame.ini), all optional
	UPROPERTY(Config) FString CrowdLoopPath; UPROPERTY(Config) FString CrowdGoalPath; UPROPERTY(Config) FString CrowdGroanPath; UPROPERTY(Config) FString WhistlePath;
	UPROPERTY(Config) FString YayPath; UPROPERTY(Config) FString WoohooPath; UPROPERTY(Config) FString OohPath; UPROPERTY(Config) FString OhNoPath;
	UPROPERTY(Config) float CrowdVolume = 0.35f;
	// pushes the scalability groups to Epic (3) when the match starts, so Lumen, shadows and foliage run at full quality
	UPROPERTY(Config) bool bForceEpicScalability = true;

	UFUNCTION(BlueprintCallable, Category="Match") void StartMatch();
	UFUNCTION(BlueprintCallable, Category="Match") void EndMatch();
	// the options, from Cam's buttons
	UFUNCTION(BlueprintCallable, Category="Match") void CycleDifficulty();
	UFUNCTION(BlueprintCallable, Category="Match") void NextVenue();
	UFUNCTION(BlueprintCallable, Category="Match") void ToggleCamera();
	UFUNCTION(BlueprintCallable, Category="Match") void CyclePlayer2();
	const FNunheadDiff& Diff() const;
	bool IsTVCamera() const { return bTVCamera || Player2Mode != 0; }
	void BallInGoal(AGoal* Goal, AFootball* InBall);
	void Feed(const FString& Text, float Seconds = 2.5f);
	virtual void BeginPlay() override;
	virtual void Tick(float DeltaSeconds) override;
private:
	void Play2D(USoundBase* Sound, float Volume = 1.f);
	void ResetPlay();
	void SetVenue(int32 Index);
	void SetPlayer2(int32 Mode);
	void PlaceHumans();
	void UpdatePlayer2();
	void UpdateTV(float Dt);
	void TraceGround();
	UPROPERTY() USoundBase* CrowdLoop = nullptr; UPROPERTY() USoundBase* CrowdGoal = nullptr; UPROPERTY() USoundBase* CrowdGroan = nullptr; UPROPERTY() USoundBase* Whistle = nullptr;
	UPROPERTY() USoundBase* Yay = nullptr; UPROPERTY() USoundBase* Woohoo = nullptr; UPROPERTY() USoundBase* Ooh = nullptr; UPROPERTY() USoundBase* OhNo = nullptr;
	UPROPERTY() UAudioComponent* CrowdAC = nullptr;
	UPROPERTY() TArray<AMatchVenue*> Venues; int32 VenueIndex = -1;
	UPROPERTY() AGoal* HomeGoal = nullptr; UPROPERTY() AGoal* AwayGoal = nullptr;
	UPROPERTY() TArray<ABotPlayer*> Bots; TArray<FVector2D> BotSpots;   // each bot's place as fractions of the half length and half width
	UPROPERTY() ACameraActor* TVCam = nullptr; bool bTVActive = false;
	UPROPERTY() APlayerController* P2PC = nullptr;
	float MessageT = 0.f;
	float ReplayLock = 0.f;
	float OutT = 0.f;
	bool bThrowIn = false; FVector ThrowInSpot = FVector::ZeroVector;   // a ball over the side restarts from where it went out
	float GroundZ = 0.f;   // the pitch surface under the ball's spawn, traced at start: the Green is not at Z = 0
	float Elapsed = 0.f; bool bShotTaken = false; bool bStartApplied = false;
};
