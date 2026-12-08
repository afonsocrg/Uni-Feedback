---
name: Database Naming Conventions
description: Reference documentation for database schema naming conventions including tables, columns, timestamps, and foreign keys. Use when creating or modifying database schemas.
user-invocable: false
---

# Database Naming Conventions

This document defines the naming conventions for database schemas in the Uni Feedback codebase.

## Column Naming

### Case Conventions

- **TypeScript (Drizzle schema)**: camelCase (`courseId`, `createdAt`)
- **PostgreSQL columns**: snake_case (`course_id`, `created_at`)

```typescript
// Example from schema file
export const courses = pgTable('courses', {
  id: serial('id').primaryKey(),
  degreeId: integer('degree_id').references(() => degrees.id),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow()
})
```

### Timestamp Columns

Follow the `<action>At` pattern:

| Column | Usage |
|--------|-------|
| `createdAt` / `created_at` | When record was created |
| `updatedAt` / `updated_at` | When record was last modified |
| `approvedAt` / `approved_at` | When record was approved |
| `deletedAt` / `deleted_at` | Soft deletion timestamp |
| `reviewedAt` / `reviewed_at` | When record was reviewed |
| `analyzedAt` / `analyzed_at` | When record was analyzed |
| `moderatedAt` / `moderated_at` | When record was moderated |

**Avoid prefixes like `last_`** - timestamps inherently represent the most recent occurrence.

```typescript
// ✅ Correct
updatedAt: timestamp('updated_at', { withTimezone: true })

// ❌ Incorrect - redundant prefix
lastUpdatedAt: timestamp('last_updated_at', { withTimezone: true })
```

### Foreign Key Columns

Use `<table_singular>Id` pattern:

```typescript
// ✅ Correct
courseId: integer('course_id').references(() => courses.id)
degreeId: integer('degree_id').references(() => degrees.id)
userId: integer('user_id').references(() => users.id)

// ❌ Incorrect
course: integer('course').references(() => courses.id)
course_fk: integer('course_fk').references(() => courses.id)
```

### Boolean Columns

Use `is<Adjective>` or `has<Noun>` pattern:

```typescript
// ✅ Correct
isMandatory: boolean('is_mandatory')
hasMandatoryExam: boolean('has_mandatory_exam')
hasTeaching: boolean('has_teaching')

// ❌ Incorrect
mandatory: boolean('mandatory')
mandatoryExam: boolean('mandatory_exam')
```

### Count/Aggregate Columns

Use descriptive names with the measurement:

```typescript
// ✅ Correct
totalFeedbackCount: integer('total_feedback_count')
courseCount: integer('course_count')
feedbackCount: integer('feedback_count')
averageRating: real('average_rating')
averageWorkload: real('average_workload')

// ❌ Incorrect
count: integer('count')  // Too vague
numFeedback: integer('num_feedback')  // Use "count" suffix
```

## Table Naming

### Regular Tables

Use plural snake_case:

```typescript
// ✅ Correct
pgTable('courses', { ... })
pgTable('degrees', { ... })
pgTable('users', { ... })
pgTable('course_stats', { ... })
pgTable('degree_stats', { ... })

// ❌ Incorrect
pgTable('Course', { ... })
pgTable('course', { ... })  // Should be plural
```

### Junction/Association Tables

Use `mtm_<table1>__<table2>` pattern (many-to-many):

```typescript
// ✅ Correct
pgTable('mtm_course_groups__courses', { ... })

// ❌ Incorrect
pgTable('course_groups_courses', { ... })
pgTable('courseGroupsCourses', { ... })
```

## Enum Naming

Use snake_case for enum type names and values:

```sql
CREATE TYPE "report_category" AS ENUM (
  'harassment_hate_speech',
  'spam_irrelevant',
  'inaccurate_information'
);
```

## Index Naming

Use `<table>_<column>_idx` pattern:

```sql
CREATE INDEX "course_stats_updated_at_idx" ON "course_stats" ("updated_at");
CREATE INDEX "reports_feedback_id_idx" ON "reports" ("feedback_id");
```

## Foreign Key Constraint Naming

Use `<table>_<column>_<ref_table>_<ref_column>_fk` pattern:

```sql
ALTER TABLE "course_stats" ADD CONSTRAINT "course_stats_course_id_courses_id_fk"
  FOREIGN KEY ("course_id") REFERENCES "courses"("id");
```

## Quick Reference

| Element | Convention | Example |
|---------|------------|---------|
| Table name | plural snake_case | `course_stats` |
| Column (TS) | camelCase | `courseId` |
| Column (SQL) | snake_case | `course_id` |
| Timestamp | `<action>At` | `updatedAt` |
| Foreign key | `<table>Id` | `degreeId` |
| Boolean | `is<Adj>` / `has<Noun>` | `isMandatory` |
| Count | `<thing>Count` | `feedbackCount` |
| Junction table | `mtm_<t1>__<t2>` | `mtm_course_groups__courses` |
| Index | `<table>_<col>_idx` | `courses_degree_id_idx` |
