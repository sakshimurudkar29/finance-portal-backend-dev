#!/bin/bash
# Day 7 Production Database Backup & Rollback Playbook
# 
# WARNING: The restore command is DESTRUCTIVE. It drops existing tables 
# before restoring. Only use in emergency rollback scenarios.

set -e

DB_URL=${DATABASE_URL:-"postgres://user:pass@localhost:5432/zyoris_db"}
BACKUP_FILE="backup_$(date +%Y%m%d_%H%M%S).sql"

echo "============================================="
echo "   Database Backup & Rollback Utility        "
echo "============================================="
echo "1) Create Backup"
echo "2) Execute Rollback (Restore from backup)"
echo "3) Exit"
echo "============================================="
read -p "Select an option: " OPTION

if [ "$OPTION" = "1" ]; then
    echo "Creating backup..."
    # pg_dump requires PGPASSWORD to be set if not using .pgpass
    # For safety in this template, we assume DB_URL works with pg_dump
    pg_dump "$DB_URL" -F c -f "$BACKUP_FILE"
    echo "✅ Backup created successfully: $BACKUP_FILE"
elif [ "$OPTION" = "2" ]; then
    read -p "Enter backup file name to restore (e.g. backup_20260912_120000.sql): " RESTORE_FILE
    if [ -f "$RESTORE_FILE" ]; then
        echo "🚨 WARNING: This will overwrite the database and drop objects!"
        read -p "Are you absolutely sure? (Type 'YES' to confirm): " CONFIRM
        if [ "$CONFIRM" = "YES" ]; then
            echo "Starting restore..."
            pg_restore -c -d "$DB_URL" "$RESTORE_FILE"
            echo "✅ Rollback completed successfully."
        else
            echo "Rollback aborted."
        fi
    else
        echo "❌ File $RESTORE_FILE does not exist."
    fi
else
    echo "Exiting."
fi
