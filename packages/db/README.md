# Uni Feedback Database (Postgres)

## Joint degrees (a degree taught by several schools)

Many degrees are registered "em associação": one degree, one set of courses, taught by several schools
(Ciências da Nutrição: FMUL, FFUL and FMH). Migration 0070 models it like this:

- **One row in `degrees`.** Its identity is the SIMGES registration (`sources.degree_external_ids`, source
  `simges`), not its name or DGES course code. Two rows with the same registration are the same degree loaded
  twice: merge them.
- **`degrees.faculty_id` is the primary school.** It owns the canonical URL, admissions, fees and the admin pages.
- **`simges_units`**: every SIMGES teaching unit in the country (`simges_key` like `uo/221`), with a website and
  its SIMGES page. `faculty_id` is set when the unit is one of our faculties.
- **`mtm_degrees__partner_units`**: the degree's partner schools only, never the primary. `source` is `simges`
  (generated, replaced on refresh) or `manual` (kept).
- **View `faculty_degrees (faculty_id, degree_id, is_primary)`**: every faculty that teaches each degree, primary
  and partners on the site, already deduplicated.

On the site, a partner on Uni Feedback shows the degree under its own header (canonical to the primary) and
without admission, outcome or fee figures; a partner not on the site is named with a link out. Totals count a
joint degree once.

**When writing a query:** never list "degrees of faculty X" with `degrees.faculty_id` alone. Use
`degreeTaughtAt` / `degreeAliasTaughtAt`, the `faculty_degrees` view, or `getDegreeSchools` from
`src/queries/jointDegrees.ts`. All the rules: `.claude/skills/joint-degrees.md`.

This package contains 



#### Docker Setup Issues

**Problem**: When running `bun db:start` or `docker-compose up -d`, you get errors like:
- `Cannot connect to the Docker daemon at unix:///Users/afonsocrg/.colima/default/docker.sock. Is the docker daemon running?`

**Solution**:

1. **Install Docker and Colima** (if not already installed):
   ```bash
   # Install via Homebrew
   brew install docker colima
   ```

2. **Start Colima** (Docker daemon for macOS):
   ```bash
   colima start
   ```

3. **Verify Docker is working**:
   ```bash
   docker ps
   ```

4. **Start the database**:
   ```bash
   # Use bun (recommended)
   bun db:start

   # Or use docker-compose directly
   docker-compose up -d
   ```

5. **Check container status**:
   ```bash
   docker ps
   ```

#### Optional: Auto-start Colima on Boot

To avoid manually starting Colima after each restart, you can enable auto-start:

```bash
# Enable Colima to start automatically on login
brew services start colima

# Verify it's enabled
brew services list | grep colima
```

If you prefer manual control, you can disable auto-start:
```bash
brew services stop colima
```

**Note**: If auto-start is not enabled, you'll need to run `colima start` after each restart before using Docker commands.