/**
 * CentralApi backed by @gitbeaker/rest.
 */

import { Gitlab } from "@gitbeaker/rest";
import type {
  CentralApi,
  IssueInfo,
  MergeRequestInfo,
  NoteInfo,
  ProjectInfo,
} from "./resolve";
import type { NotePointer } from "./payload";

const HTTP_NOT_FOUND = 404;

function httpStatus(error: unknown): number | undefined {
  const err = error as {
    cause?: { response?: { status?: number } };
    response?: { status?: number };
  };
  return err?.cause?.response?.status ?? err?.response?.status;
}

export function createCentralApi(host: string, token: string): CentralApi {
  const api = new Gitlab({ host, token });

  return {
    async getProject(projectId) {
      return (await api.Projects.show(projectId)) as unknown as ProjectInfo;
    },

    async getNote(pointer: NotePointer) {
      const notes =
        pointer.noteableType === "MergeRequest"
          ? api.MergeRequestNotes
          : api.IssueNotes;
      return (await notes.show(
        pointer.projectId,
        pointer.resourceIid,
        pointer.noteId,
      )) as unknown as NoteInfo;
    },

    async getMergeRequest(projectId, iid) {
      return (await api.MergeRequests.show(
        projectId,
        iid,
      )) as unknown as MergeRequestInfo;
    },

    async getIssue(projectId, iid) {
      return (await api.Issues.show(iid, {
        projectId,
      })) as unknown as IssueInfo;
    },

    async getAccessLevel(projectId, username) {
      const users = (await api.Users.all({ username })) as unknown as Array<{
        id: number;
      }>;
      const user = users[0];
      if (!user) return 0;
      try {
        const member = (await api.ProjectMembers.show(projectId, user.id, {
          includeInherited: true,
        })) as unknown as { access_level: number };
        return member.access_level;
      } catch (error) {
        if (httpStatus(error) === HTTP_NOT_FOUND) return 0;
        throw error;
      }
    },

    async getCurrentUsername() {
      const user = (await api.Users.showCurrentUser()) as unknown as {
        username: string;
      };
      return user.username;
    },

    async createBranch(projectId, branch, ref) {
      await api.Branches.create(projectId, branch, ref);
    },
  };
}
