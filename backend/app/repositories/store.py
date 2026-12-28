"""Unified repository layer supporting MongoDB and an explicit dev in-memory fallback."""

from copy import deepcopy
import threading
from typing import Any, Callable, Dict, List, Optional, Tuple


def _match_filter(doc: Dict[str, Any], query: Dict[str, Any]) -> bool:
    """Evaluate a focused subset of MongoDB query operators for in-memory parity."""
    for key, expected in query.items():
        if key == "$or":
            if not any(_match_filter(doc, sub) for sub in expected):
                return False
            continue
        actual = doc.get(key)
        if isinstance(expected, dict):
            for op, val in expected.items():
                if op == "$in" and actual not in val:
                    return False
                elif op == "$nin" and actual in val:
                    return False
                elif op == "$ne" and actual == val:
                    return False
                elif op == "$exists" and (key in doc) != bool(val):
                    return False
        else:
            if actual != expected:
                return False
    return True


def _apply_update(doc: Dict[str, Any], update: Dict[str, Any]) -> None:
    if "$set" in update:
        for k, v in update["$set"].items():
            doc[k] = deepcopy(v)
    if "$inc" in update:
        for k, v in update["$inc"].items():
            doc[k] = (doc.get(k) or 0) + v
    if "$addToSet" in update:
        for k, v in update["$addToSet"].items():
            lst = doc.setdefault(k, [])
            if v not in lst:
                lst.append(deepcopy(v))
    if "$push" in update:
        for k, v in update["$push"].items():
            doc.setdefault(k, []).append(deepcopy(v))
    if "$pull" in update:
        for k, cond in update["$pull"].items():
            lst = doc.get(k)
            if not isinstance(lst, list):
                continue
            if isinstance(cond, dict):
                doc[k] = [
                    item for item in lst
                    if not (isinstance(item, dict) and _match_filter(item, cond))
                ]
            else:
                doc[k] = [item for item in lst if item != cond]


class DuplicateRecordError(Exception):
    """Raised when attempting to insert or update a record violating a unique constraint."""


class CollectionRepository:
    """Abstract interface over a single collection (users, drivers, bookings, ride_history, journeys)."""

    def insert_one(self, doc: Dict[str, Any]) -> Dict[str, Any]:
        raise NotImplementedError

    def find_one(self, query: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        raise NotImplementedError

    def find_many(
        self,
        query: Optional[Dict[str, Any]] = None,
        sort_key: Optional[str] = None,
        descending: bool = True,
        limit: int = 100,
    ) -> List[Dict[str, Any]]:
        raise NotImplementedError

    def update_one(self, query: Dict[str, Any], update: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        raise NotImplementedError

    def delete_one(self, query: Dict[str, Any]) -> bool:
        raise NotImplementedError

    def delete_many(self, query: Dict[str, Any]) -> int:
        raise NotImplementedError

    def count(self, query: Optional[Dict[str, Any]] = None) -> int:
        raise NotImplementedError


class MongoCollectionRepository(CollectionRepository):
    """Real MongoDB-backed repository."""

    def __init__(self, collection):
        self._col = collection

    def insert_one(self, doc: Dict[str, Any]) -> Dict[str, Any]:
        from pymongo.errors import DuplicateKeyError

        try:
            self._col.insert_one(deepcopy(doc))
        except DuplicateKeyError as exc:
            raise DuplicateRecordError(str(exc)) from exc
        return deepcopy(doc)

    def find_one(self, query: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        result = self._col.find_one(query)
        return deepcopy(result) if result else None

    def find_many(
        self,
        query: Optional[Dict[str, Any]] = None,
        sort_key: Optional[str] = None,
        descending: bool = True,
        limit: int = 100,
    ) -> List[Dict[str, Any]]:
        cursor = self._col.find(query or {})
        if sort_key:
            cursor = cursor.sort(sort_key, -1 if descending else 1)
        if limit:
            cursor = cursor.limit(limit)
        return [deepcopy(d) for d in cursor]

    def update_one(self, query: Dict[str, Any], update: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        from pymongo import ReturnDocument
        from pymongo.errors import DuplicateKeyError

        try:
            result = self._col.find_one_and_update(
                query, update, return_document=ReturnDocument.AFTER
            )
        except DuplicateKeyError as exc:
            raise DuplicateRecordError(str(exc)) from exc
        return deepcopy(result) if result else None

    def delete_one(self, query: Dict[str, Any]) -> bool:
        res = self._col.delete_one(query)
        return res.deleted_count > 0

    def delete_many(self, query: Dict[str, Any]) -> int:
        res = self._col.delete_many(query)
        return int(res.deleted_count)

    def count(self, query: Optional[Dict[str, Any]] = None) -> int:
        return self._col.count_documents(query or {})


class InMemoryCollectionRepository(CollectionRepository):
    """Thread-safe in-memory repository used ONLY as an explicit development fallback."""

    def __init__(
        self,
        unique_fields: Optional[Tuple[str, ...]] = None,
        partial_unique_check: Optional[Callable[[Dict[str, Any], Dict[str, Any]], bool]] = None,
    ):
        self._docs: Dict[str, Dict[str, Any]] = {}
        self._lock = threading.Lock()
        self._unique_fields = unique_fields or ()
        self._partial_unique_check = partial_unique_check

    def _assert_unique(self, candidate: Dict[str, Any], exclude_id: Optional[str] = None) -> None:
        for existing_id, existing in self._docs.items():
            if exclude_id is not None and existing_id == exclude_id:
                continue
            for field in self._unique_fields:
                c_val = candidate.get(field)
                if c_val is not None and existing.get(field) == c_val:
                    raise DuplicateRecordError(f"Duplicate {field}: {c_val}")
            if self._partial_unique_check and self._partial_unique_check(candidate, existing):
                raise DuplicateRecordError("Duplicate record violates partial unique constraint")

    def insert_one(self, doc: Dict[str, Any]) -> Dict[str, Any]:
        with self._lock:
            stored = deepcopy(doc)
            if stored["_id"] in self._docs:
                raise DuplicateRecordError(f"Duplicate _id: {stored['_id']}")
            self._assert_unique(stored)
            self._docs[stored["_id"]] = stored
            return deepcopy(stored)

    def find_one(self, query: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        with self._lock:
            for doc in self._docs.values():
                if _match_filter(doc, query):
                    return deepcopy(doc)
            return None

    def find_many(
        self,
        query: Optional[Dict[str, Any]] = None,
        sort_key: Optional[str] = None,
        descending: bool = True,
        limit: int = 100,
    ) -> List[Dict[str, Any]]:
        with self._lock:
            matched = [
                deepcopy(d) for d in self._docs.values() if _match_filter(d, query or {})
            ]
        if sort_key:
            matched.sort(key=lambda d: str(d.get(sort_key) or ""), reverse=descending)
        return matched[:limit] if limit else matched

    def update_one(self, query: Dict[str, Any], update: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        with self._lock:
            for doc in self._docs.values():
                if _match_filter(doc, query):
                    candidate = deepcopy(doc)
                    _apply_update(candidate, update)
                    self._assert_unique(candidate, exclude_id=doc["_id"])
                    self._docs[doc["_id"]] = candidate
                    return deepcopy(candidate)
            return None

    def delete_one(self, query: Dict[str, Any]) -> bool:
        with self._lock:
            for doc_id, doc in list(self._docs.items()):
                if _match_filter(doc, query):
                    del self._docs[doc_id]
                    return True
            return False

    def delete_many(self, query: Dict[str, Any]) -> int:
        with self._lock:
            to_delete = [doc_id for doc_id, doc in self._docs.items() if _match_filter(doc, query)]
            for doc_id in to_delete:
                del self._docs[doc_id]
            return len(to_delete)

    def count(self, query: Optional[Dict[str, Any]] = None) -> int:
        with self._lock:
            return sum(1 for d in self._docs.values() if _match_filter(d, query or {}))


class DataStore:
    """Holds all collections with truthful storage backend metadata."""

    def __init__(
        self,
        mode: str,
        users: CollectionRepository,
        drivers: CollectionRepository,
        bookings: CollectionRepository,
        ride_history: CollectionRepository,
        journeys: Optional[CollectionRepository] = None,
        ai_conversations: Optional[CollectionRepository] = None,
        ai_messages: Optional[CollectionRepository] = None,
        ai_preferences: Optional[CollectionRepository] = None,
        ride_reviews: Optional[CollectionRepository] = None,
        notifications: Optional[CollectionRepository] = None,
        parcels: Optional[CollectionRepository] = None,
        promotions: Optional[CollectionRepository] = None,
        promo_redemptions: Optional[CollectionRepository] = None,
        reason: Optional[str] = None,
        database_name: Optional[str] = None,
        indexes_ready: bool = False,
    ):
        self.mode = mode  # "mongodb" | "in_memory_fallback"
        self.is_persistent = mode == "mongodb"
        self.reason = reason
        self.database_name = database_name if self.is_persistent else None
        self.indexes_ready = indexes_ready
        self.collections = (
            "users",
            "drivers",
            "bookings",
            "ride_history",
            "journeys",
            "ai_conversations",
            "ai_messages",
            "ai_preferences",
            "ride_reviews",
            "notifications",
            "parcels",
            "promotions",
            "promo_redemptions",
        )
        self.users = users
        self.drivers = drivers
        self.bookings = bookings
        self.ride_history = ride_history
        self.journeys = journeys if journeys is not None else InMemoryCollectionRepository()
        self.ai_conversations = (
            ai_conversations if ai_conversations is not None else InMemoryCollectionRepository()
        )
        self.ai_messages = (
            ai_messages if ai_messages is not None else InMemoryCollectionRepository()
        )
        self.ai_preferences = (
            ai_preferences
            if ai_preferences is not None
            else InMemoryCollectionRepository(unique_fields=("passenger_id",))
        )
        self.ride_reviews = (
            ride_reviews
            if ride_reviews is not None
            else InMemoryCollectionRepository(unique_fields=("booking_id",))
        )
        self.notifications = (
            notifications
            if notifications is not None
            else InMemoryCollectionRepository(unique_fields=("event_key",))
        )
        self.parcels = (
            parcels
            if parcels is not None
            else InMemoryCollectionRepository(unique_fields=("parcel_code",))
        )
        self.promotions = (
            promotions
            if promotions is not None
            else InMemoryCollectionRepository(unique_fields=("code",))
        )
        self.promo_redemptions = (
            promo_redemptions
            if promo_redemptions is not None
            else InMemoryCollectionRepository()
        )
