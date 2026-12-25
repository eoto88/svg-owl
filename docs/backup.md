# Encrypted backup

Optional. Every day, [restic](https://restic.net) sends the folder of drawings and the database (tags, notes, favorites, origins, collections) to S3-compatible storage. It checks the repository every week and tries a restoration every month. A failure shows a notification and a warning in SVG Owl.

Your storage provider may charge for it.

## Set up

1. Create a bucket reserved for this backup, with **versioning** on.
2. Add a lifecycle rule that deletes **non-current versions after 30 days**.
3. Create an S3 user reserved for this backup, with the policy below (replace `BUCKET`). It can add backups but not delete them, so a compromised computer cannot erase them:

   ```json
   {
     "Statement": [
       {
         "Sid": "List",
         "Effect": "Allow",
         "Action": ["s3:ListBucket", "s3:GetBucketLocation", "s3:ListBucketMultipartUploads"],
         "Resource": ["arn:aws:s3:::BUCKET"]
       },
       {
         "Sid": "ReadAndAdd",
         "Effect": "Allow",
         "Action": ["s3:GetObject", "s3:PutObject", "s3:ListMultipartUploadParts", "s3:AbortMultipartUpload"],
         "Resource": ["arn:aws:s3:::BUCKET/svg-owl/*"]
       },
       {
         "Sid": "ResticLocks",
         "Effect": "Allow",
         "Action": ["s3:DeleteObject"],
         "Resource": ["arn:aws:s3:::BUCKET/svg-owl/locks/*"]
       }
     ]
   }
   ```

4. On your computer, with restic installed:

   ```bash
   scripts/backup/install.sh                # creates ~/.config/svg-owl/backup
   nano ~/.config/svg-owl/backup/s3.env     # address, bucket and keys
   scripts/backup/install.sh                # enables the daily timer
   systemctl --user start svg-owl-backup    # first backup
   ```

**Copy the restic password** (`~/.config/svg-owl/backup/restic-password`) and the keys to your password manager. Without this password, nobody can read the backups.

## Restore

```bash
scripts/backup/restore.sh                      # lists the backups
scripts/backup/restore.sh latest ~/restored    # to a new folder: drawings/ and database/
```

Nothing is replaced in place: copy what is missing by hand. For the database, stop SVG Owl, then copy `database/library.db` to `data/` and delete `library.db-wal` and `library.db-shm` there.

## Reduce the size

Old backups are never deleted automatically: a key able to delete, kept on this computer, would defeat the protection. If the repository becomes too large, use a temporary key with the right to delete, in a terminal, without saving it:

```bash
restic forget --tag svg-owl --keep-daily 14 --keep-weekly 8 --keep-monthly 12 --prune
```
