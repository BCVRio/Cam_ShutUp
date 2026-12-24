#include "MatchVenue.h"
#include "Components/SceneComponent.h"

AMatchVenue::AMatchVenue()
{
	PrimaryActorTick.bCanEverTick = false;
	RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
}
