package com.hangoutplanner.android

import java.time.LocalDate

data class Profile(val id: String, val username: String)

data class PlannerGroup(
    val id: String,
    val name: String,
    val creatorProfileId: String?,
    val archivedAt: String?,
)

data class Member(
    val id: String,
    val name: String,
    val color: String,
    val profileId: String?,
    val username: String?,
)

data class TimeRange(val start: Int, val end: Int)

enum class Status { Free, Busy, Unsure, Unknown }

data class RangeStatus(val range: TimeRange, val status: Status)

data class Availability(
    val memberId: String,
    val date: LocalDate,
    val range: TimeRange,
    val status: Status,
)

enum class Response { Going, Maybe, Cant }

data class Rsvp(val eventId: String, val memberId: String, val response: Response)

data class EventInput(
    val title: String,
    val date: LocalDate,
    val start: Int,
    val end: Int?,
    val location: String,
    val mapLink: String?,
    val notes: String,
)

data class HangoutEvent(val id: String, val input: EventInput)

data class GroupData(
    val group: PlannerGroup,
    val members: List<Member>,
    val availability: List<Availability>,
    val events: List<HangoutEvent>,
    val rsvps: List<Rsvp>,
)

enum class PlannerError {
    Configuration,
    Offline,
    PermissionDenied,
    NotFound,
    GroupArchived,
    UsernameTaken,
    InvalidUsername,
    InvalidProfileCode,
    InvalidInput,
    Storage,
    Server,
}

class PlannerException(val kind: PlannerError, cause: Throwable? = null) : Exception(kind.name, cause)
